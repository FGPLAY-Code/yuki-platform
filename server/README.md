# Yuki Platform · Backend (M1)

LLM API 网关后端：下游统一 OpenAI 协议接入，上游渠道转发，核心是**额度预扣/结算**与**加密链路**。

- Go 1.27 · Gin · GORM · PostgreSQL 16 · Redis 7
- 模块化单体：控制面（Console API）+ 数据面（Relay）+ 计费 + 渠道调度
- 详细设计见 [`../docs/backend-design.md`](../docs/backend-design.md)

## M1 已实现

| 模块 | 内容 |
|------|------|
| 认证 | 注册（可关、可配赠送额度）、登录、Argon2id、JWT access 2h + refresh 7d（Redis 可吊销）、角色 RBAC |
| 用户 | 个人信息/改密、API Key 全生命周期（一次性明文、独立额度、模型白名单、IP 白名单、过期/禁用） |
| 数据面 | `POST /v1/chat/completions`（流式 + 非流式）、`POST /v1/embeddings`、`GET /v1/models` |
| 计费 | 预扣 → 转发 → 结算 → 回冲；用户余额 + Key 额度双重原子扣减；Redis hold + 启动恢复；计价倍率快照写流水 |
| 渠道 | CRUD、分组/权重/优先级路由、abilities 索引、OpenAI 兼容上游、真实 `/models` 探活、连续失败自动禁用 |
| 兑换码 | 批量生成（明文仅一次）、批次聚合、作废、行锁防双兑 |
| 管理端 | 用户/额度/封禁/分组/角色、渠道、计价、兑换码、平台流水、审计日志、总览统计、站点设置 |
| 安全 | 渠道密钥 AES-256-GCM（版本化轮换）、API Key/兑换码仅存 SHA-256、响应清洗上游信息、请求体上限、IP/用户限流、维护模式 |
| 运维 | 健康检查、优雅停机、日志保留清理、Dockerfile（distroless）、Compose + Caddy 可选 TLS |

M2 才实现：Claude/Gemini/Azure 适配器、`/anthropic/v1/messages` 透传、Prometheus 指标、自动恢复策略完善、多节点与日志分区。

## 目录

```
server/
├── cmd/server/          # 入口；genkeys / healthcheck 子命令
├── internal/
│   ├── config/          # env + 可选 YAML
│   ├── common/          # crypto / apperr / logger / authctx / httpx
│   ├── model/           # GORM 实体与迁移
│   ├── store/           # Redis：额度快照、hold、限流、会话
│   ├── service/         # 认证、计费、渠道、兑换、管理、统计
│   ├── middleware/      # request id / JWT / API Key / 限流 / CORS / 维护
│   ├── relay/           # OpenAI 兼容数据面与 SSE 透传
│   ├── controller/      # 控制台 HTTP 层
│   ├── router/          # 路由注册
│   └── scheduler/       # 渠道探活 / hold 恢复 / 日志清理
├── migrations/          # PostgreSQL 初始结构（生产用）
├── deploy/              # Dockerfile / compose / Caddyfile
├── tools/               # mock upstream + 端到端冒烟脚本（不参与构建）
└── .env.example
```

## 本地启动

前置：Go 1.27+、PostgreSQL 16、Redis 7。

```bash
cd server
cp .env.example .env

# 1) 生成密钥并填入 .env（MASTER_KEY / JWT_*）
go run ./cmd/server genkeys

# 2) 改 .env：DATABASE_URL、REDIS_URL、INIT_ROOT_PASSWORD
#    本地联调 mock upstream 时设 ALLOW_INSECURE_UPSTREAM=true

# 3) 启动
go run ./cmd/server
# → http://localhost:8080/healthz
```

开发期 `AUTO_MIGRATE=true` 自动建表并播种模型计价、站点配置、root 超管。生产请改为 `false` 并执行：

```bash
psql "$DATABASE_URL" -f migrations/0001_init.sql
```

### 联调（mock 上游）

```bash
node tools/mock-upstream.mjs          # 127.0.0.1:18081

# smoke 需要注入超管密码（INIT_ROOT_PASSWORD 或 SMOKE_ROOT_PASSWORD）
set -a && . .env && set +a
node tools/smoke.mjs                  # 注册→建渠道→chat/流式/embedding→兑换→统计
```

冒烟覆盖：注册/登录/刷新、RBAC、渠道探活、非流式与流式转发、embedding、余额扣减、Key 限额、兑换码双兑、统计与日志。

## API 概览

数据面（`Authorization: Bearer sk-yuki-...`，响应带 `X-Yuki-Request-Id` / `X-Yuki-Quota-Remaining`）：

```
POST /v1/chat/completions    OpenAI 兼容，支持 stream
POST /v1/embeddings
GET  /v1/models
```

控制面（JWT）：

```
POST /api/user/register | login | refresh | logout
GET/PUT /api/user/self
POST/GET /api/user/token   PUT/DELETE /api/user/token/:id
POST/GET /api/user/redemption
GET /api/user/log | /api/user/dashboard

GET/PUT    /api/admin/user[/:id]        DELETE /api/admin/user/:id
GET/POST   /api/admin/channel           PUT/DELETE /api/admin/channel/:id
POST       /api/admin/channel/:id/test  PUT /api/admin/channel/:id/status
GET        /api/admin/pricing           PUT/DELETE /api/admin/pricing/:model
POST       /api/admin/redemption        GET /api/admin/redemption/batches
POST       /api/admin/redemption/batch/:batchNo/void
PUT        /api/admin/redemption/:id/void
GET        /api/admin/log | audit | stats | settings
PUT        /api/admin/settings          # 仅超级管理员
```

错误统一信封：

```json
{ "error": { "message": "...", "type": "yuki_error", "code": "QUOTA_INSUFFICIENT" } }
```

计费单位：`1 USD = 500,000 quota`（`QUOTA_PER_UNIT`）。扣费 = `prompt_tokens × model_ratio + completion_tokens × model_ratio × completion_ratio`，向上取整；`quota_per_call` 存在时按次计费。

## Docker Compose

```bash
cd server
cp .env.example .env   # 填好密钥
docker compose -f deploy/docker-compose.yml up -d --build

# 带 Caddy 自动 HTTPS（域名需解析到本机）
YUKI_DOMAIN=api.example.com docker compose -f deploy/docker-compose.yml --profile edge up -d --build
```

Compose 会覆盖 `DATABASE_URL` / `REDIS_URL` 指向容器内服务；数据库密码可用 `POSTGRES_PASSWORD`、`REDIS_PASSWORD` 覆盖。

## 运维与安全要点

- **MASTER_KEY 必须离线备份**：丢失意味着所有渠道密钥不可恢复；轮换时填 `MASTER_KEY_PREVIOUS`（v1 只读、新密文写 v2）。
- 生产强制 `https://` 上游；仅本地 `ALLOW_INSECURE_UPSTREAM=true` + localhost 允许 http。
- 上游错误、URL、Key 不返回给下游；响应 `model` 字段会改写回下游模型名。
- 额度事实源在 PostgreSQL（条件 UPDATE + 行锁）；Redis 只用于预检、hold、限流与会话。
- 流式响应的 `X-Yuki-Quota-Remaining` 为预扣后余额；最终余额以结算日志为准（HTTP/2 无 trailer 支持）。
- 站点维护模式会拒绝普通用户的 `/v1/*` 请求，管理员仍可调试。
- 生产建议关闭 `AUTO_MIGRATE`、设置强口令、Redis 密码、TLS 反代与 HSTS。

## 测试

```bash
go test ./...
go vet ./...
```

`tools/smoke.mjs` 是端到端验证（需要运行中的服务与 mock upstream），不是单元测试。