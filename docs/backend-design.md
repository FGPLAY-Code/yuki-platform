# Yuki Platform 后端设计文档

> 版本：v0.1（规划稿） · 日期：2026-12-05
> 定位：LLM API 开放平台网关。平台不本地部署模型，从上游渠道获取模型能力，向下游用户统一分发，核心职责是**额度管理**与**加密链路**。

---

## 1. 技术选型

| 层面 | 选型 | 说明 |
|------|------|------|
| 语言 | Go 1.23+ | 高并发 SSE 流式转发，单二进制部署 |
| Web 框架 | Gin | 生态最成熟，中间件丰富 |
| ORM | GORM + AutoMigrate | 搭配手写 SQL 处理热点路径（原子扣费） |
| 数据库 | PostgreSQL 16 | 用户/额度/渠道/日志，事务保证扣费一致性 |
| 缓存 | Redis 7 | 限流计数、渠道缓存、会话、临时状态 |
| 认证 | JWT (golang-jwt) + API Key | 控制台用 JWT，数据面用 API Key |
| 日志 | slog（结构化） | 请求日志入库，运行日志落盘/stdout |
| 配置 | 环境变量 + YAML | 12-factor，敏感项仅环境变量 |
| 部署 | Docker Compose（单体起步） | 预留无状态水平扩展能力 |

**架构形态：模块化单体（modular monolith）。** 网关转发、控制台 API、计费服务在同一进程内，按包边界隔离；规模上来后可将 relay 数据面独立拆分。

---

## 2. 总体架构

```
                        ┌─────────────────────────────────────────┐
                        │              Yuki Platform               │
 下游用户                │                                          │        上游供应商
┌──────────┐  HTTPS   ┌─▼──────────┐   ┌─────────────┐   ┌───────┐  HTTPS  ┌──────────┐
│ OpenAI   │─────────▶│  数据面     │   │  计费引擎    │   │ 渠道   │────────▶│ OpenAI   │
│ SDK/CLI  │  /v1/*   │  Relay     │──▶│  Billing    │   │ 路由   │         │ Claude   │
├──────────┤          │  协议适配器 │   └─────────────┘   │ 选择   │         │ Gemini   │
│ Claude   │─────────▶│            │                     └───────┘         │ 兼容站   │
│ SDK      │ /anthropic/*                                                  └──────────┘
└──────────┘          ┌────────────┐   ┌─────────────┐
┌──────────┐  HTTPS   │  控制面     │   │ PostgreSQL  │  用户/额度/渠道/日志
│ Web 控制台│─────────▶│  Console   │──▶│ Redis       │  缓存/限流/会话
│ (管理+用户)│  JWT    │  API       │   └─────────────┘
└──────────┘          └────────────┘
```

- **数据面（Relay）**：无状态请求转发管道，负责协议转换、流式透传、用量统计。
- **控制面（Console API）**：用户注册登录、API Key 管理、额度查询、兑换码；管理员管理渠道/用户/额度。
- **计费引擎**：预扣 → 转发 → 结算 → 回冲，全流程额度一致性。
- **渠道路由**：根据用户分组、模型名、渠道优先级与权重选择上游。

---

## 3. 核心领域模型

### 3.1 数据表设计（PostgreSQL）

#### users — 用户
```
id              bigserial PK
username        varchar(64)  UNIQUE NOT NULL
password_hash   varchar(255) NOT NULL          -- Argon2id
email           varchar(128) UNIQUE
role            smallint     DEFAULT 1         -- 1=普通用户 10=管理员 100=超级管理员
status          smallint     DEFAULT 1         -- 1=启用 2=禁用 3=封禁
quota           bigint       DEFAULT 0         -- 剩余额度（最小单位，见 §5）
used_quota      bigint       DEFAULT 0         -- 累计已消耗
request_count   bigint       DEFAULT 0
group           varchar(32)  DEFAULT 'default' -- 用户分组，决定可用渠道池
aff_code        varchar(32)  UNIQUE            -- 邀请码（预留）
created_at / updated_at / last_login_at
```

#### tokens — 用户的 API Key（下游凭证）
```
id              bigserial PK
user_id         bigint FK → users
name            varchar(64)
key_hash        varchar(64)  UNIQUE NOT NULL   -- SHA-256(明文key)，明文不落库
key_prefix      varchar(16)  NOT NULL          -- 'sk-yuki-xxxx...' 前8位，用于展示与定位
remain_quota    bigint                         -- 该 key 独立额度上限（可选）
unlimited_quota boolean DEFAULT false
used_quota      bigint      DEFAULT 0
model_limits    jsonb                          -- 允许调用的模型白名单，null=不限
ip_limits       jsonb                          -- 允许的来源 IP/CIDR，null=不限
expired_at      timestamptz                    -- null=永不过期
status          smallint    DEFAULT 1          -- 1=启用 2=禁用 3=已耗尽 4=已过期
last_used_at    timestamptz
created_at
```

#### channels — 上游渠道
```
id              bigserial PK
type            smallint     NOT NULL          -- 渠道协议类型（见 §6 适配器注册表）
name            varchar(64)
base_url        varchar(255)                   -- 上游地址，必须 https://（本地调试可白名单例外）
api_key_enc     bytea        NOT NULL          -- AES-256-GCM 加密后的上游密钥（见 §8）
models          text[]       NOT NULL          -- 该渠道支持的模型列表
model_mapping   jsonb                          -- 下游模型名 → 上游模型名 映射
groups          text[]       DEFAULT '{default}' -- 可服务的用户分组
weight          int          DEFAULT 10        -- 同优先级内加权随机
priority        int          DEFAULT 0         -- 数值越大越优先
status          smallint     DEFAULT 1         -- 1=启用 2=手动禁用 3=自动禁用（健康检查失败）
test_model      varchar(64)                    -- 健康检查用模型
auto_ban        boolean      DEFAULT true      -- 连续失败是否自动禁用
fail_count / last_fail_at / last_test_at
created_at / updated_at
```

#### abilities — 渠道路由索引表（group × model → channel）
```
group     varchar(32)
model     varchar(64)
channel_id bigint FK → channels
enabled   boolean
PRIMARY KEY (group, model, channel_id)
```
渠道增删改时同步维护。选路时一条 SQL 命中候选集，避免扫描 channels.models 数组。

#### redemptions — 兑换码
```
id          bigserial PK
code_hash   varchar(64)  UNIQUE NOT NULL       -- SHA-256(code)，明文仅生成时返回
quota       bigint       NOT NULL
status      smallint     DEFAULT 1             -- 1=未使用 2=已使用 3=已作废
user_id     bigint                             -- 兑换人
created_by  bigint                             -- 生成管理员
redeemed_at timestamptz
created_at
```

#### logs — 消费/充值/操作流水（只增不改）
```
id              bigserial PK
type            smallint     -- 1=充值(兑换) 2=消费 3=管理操作 4=系统
user_id / token_id / channel_id  bigint
model_name      varchar(64)
prompt_tokens / completion_tokens int
quota           bigint       -- 本次变动额（消费为负向记录，统一存正数+type区分）
content         text         -- 摘要，如 "模型倍率 1.5，补全倍率 4"
request_id      varchar(36)  -- 全链路追踪 ID，也回写到响应头
ip              inet
created_at     timestamptz
-- 按月做表分区（PARTITION BY RANGE created_at），保留策略可配
```

#### model_pricing — 模型计价表
```
model_name       varchar(64) PK
model_ratio      numeric(10,4)  -- 相对基准价的倍率
completion_ratio numeric(10,4)  -- 输出/输入价格比
quota_per_call   bigint         -- 按次计费模型的固定价（可选，与 token 计费二选一）
enabled          boolean
```

#### 其他
- `sessions`（或纯 JWT + Redis 黑名单）：控制台会话吊销。
- `settings`：站点配置 KV（站点名、注册开关、默认赠送额度等）。
- `audit_logs`：管理员敏感操作审计（改额度、改渠道、封号），只增。

### 3.2 实体关系

```
users 1─N tokens          （一个用户多把 key）
users 1─N logs            （消费流水）
users N─M channels        （经由 group + abilities 路由）
users 1─N redemptions     （兑换记录）
```

---

## 4. API 设计

### 4.1 数据面（下游用户调用，API Key 认证）

| 端点 | 说明 | MVP |
|------|------|-----|
| `POST /v1/chat/completions` | OpenAI 格式对话（流式/非流式） | ✅ |
| `POST /v1/embeddings` | 向量化 | ✅ |
| `GET  /v1/models` | 列出该用户分组可用的模型（聚合 abilities） | ✅ |
| `POST /v1/images/generations` | 绘图 | M2 |
| `POST /v1/responses` | OpenAI Responses API | M3 |
| `POST /anthropic/v1/messages` | Claude SDK 原生透传 | M2 |
| `POST /gemini/v1beta/...` | Gemini 原生透传 | M3 |

所有响应带 `X-Yuki-Request-Id`、`X-Yuki-Quota-Remaining` 头，方便下游排查与余额感知。

### 4.2 控制台 — 用户侧（JWT 认证）

```
POST   /api/user/register          注册（可关，注册送额度可配）
POST   /api/user/login             登录 → JWT (access 2h + refresh 7d)
POST   /api/user/refresh           刷新令牌
GET    /api/user/self              个人信息 + 额度
PUT    /api/user/self              改资料/密码
POST   /api/user/token             创建 API Key（明文仅此一次返回）
GET    /api/user/token             Key 列表（只显示前缀）
PUT    /api/user/token/:id         改名/限额/限模型/禁用
DELETE /api/user/token/:id         删除
POST   /api/user/redemption        兑换码充值
GET    /api/user/log               消费流水（分页、按时间/模型过滤）
GET    /api/user/dashboard         用量统计（按天/模型聚合）
```

### 4.3 控制台 — 管理侧（JWT + role ≥ 管理员）

```
用户管理    GET/PUT /api/admin/user...        改额度、封禁、改分组、删除
兑换码      POST /api/admin/redemption        批量生成（返回明文列表，一次性）
            PUT  /api/admin/redemption/:id    作废
渠道管理    CRUD /api/admin/channel           含"测试渠道"按钮（真实探活）
            PUT  /api/admin/channel/:id/status 手动启停
计价管理    CRUD /api/admin/pricing           模型倍率维护
日志        GET  /api/admin/log               全平台流水/审计
系统        GET  /api/admin/stats             总览（用户数、今日消费、渠道健康）
            GET/PUT /api/admin/settings       站点配置
```

---

## 5. 计费与额度体系（核心）

### 5.1 额度单位

内部统一使用 **quota（int64 最小单位）**，锚定美元：`1 USD = 500,000 quota`。

计价公式（按 token 计费）：

```
prompt_quota     = prompt_tokens     × model_ratio × 基准单价(=1 quota/token 基准下即倍率直乘)
completion_quota = completion_tokens × model_ratio × completion_ratio × 基准单价
total_quota      = ceil(prompt_quota + completion_quota)     // 向上取整，不足 1 按 1
```

- `model_ratio`：如 gpt-4o = 1.25，claude-sonnet = 1.5，免费模型 = 0。
- `completion_ratio`：输出通常贵于输入，如 4（输出=输入×4）。
- 按次计费模型走 `quota_per_call`。
- 计价参数快照写入 logs.content，**改价不影响历史账单可解释性**。

### 5.2 预扣—结算—回冲（防超花的关键）

流式请求的 token 用量只有结束时才知道，必须两段式：

```
① 预检+预扣（事务）
   estimate = (prompt_tokens + max_tokens_or_default) × ratio 上界
   UPDATE users SET quota = quota - :estimate
    WHERE id = :uid AND quota >= :estimate        ← 原子条件更新，天然防并发超扣
   失败(0 rows) → 402 QUOTA_INSUFFICIENT
   token 有独立限额时同法预扣 tokens.remain_quota

② 转发上游，流式透传给下游（此间额度已锁定，用户无法双花）

③ 结算（事务）
   actual = 从上游 usage 字段 / 流末 chunk / 本地 tokenizer 兜底 计算
   diff   = estimate - actual
   UPDATE users SET quota = quota + :diff, used_quota = :used_quota + :actual
   写 logs（type=消费），更新 token/channel 统计计数

④ 异常路径
   上游失败且未产生用量 → 全额回冲 estimate
   客户端中途断开       → 已产生的流按本地计数结算，未产生则回冲
   进程崩溃兜底         → 启动时扫描"进行中"的预扣记录（Redis 带 TTL 的 hold 集合）回冲
```

**一致性策略**：PostgreSQL 是额度的唯一事实源（source of truth）；Redis 只缓存用户额度快照用于**快速预检**（省一次 DB 往返），缓存 miss 或不足时必回源 DB 原子扣。扣费永远走 DB 条件更新，不依赖 Redis 原子性。

### 5.3 额度入账

- 兑换码：事务内 `校验 code_hash 未使用 → 标记已用 → users.quota += → 写 logs(type=充值)`，code_hash 唯一索引兜底防并发双兑。
- 管理员发放：直接改 users.quota + audit_log。
- 注册赠送：可配置金额，事务内完成。

---

## 6. 渠道路由与协议适配

### 6.1 渠道类型注册表（channels.type）

| type | 上游协议 | 说明 |
|------|---------|------|
| 1 | OpenAI | chat/embeddings/images，官方及一切兼容站 |
| 2 | Azure OpenAI | 带 api-version、部署名映射 |
| 3 | Anthropic Claude | 原生 /v1/messages |
| 4 | Google Gemini | 原生 generateContent / streamGenerateContent |
| 5 | OpenAI Responses | /v1/responses 新协议 |
| 8 | 自定义透传 | 任意 OpenAI 兼容站，仅改 base_url |

### 6.2 选路算法

```
候选 = abilities WHERE group = user.group AND model = req.model AND enabled
     ⋈ channels WHERE status = 启用
按 priority 降序分层 → 最高层内按 weight 加权随机 → 得到一个 channel
```

**失败重试**：上游返回 5xx / 超时 / 连接失败 → 换渠道重试（最多 `RETRY_TIMES=3`，指数退避 300ms/1s/3s）；4xx 中仅 429 可重试，其余（401/400/402）立即失败或换渠道一次。**已经开始向下游吐流之后不再重试**（无法回滚输出）。

**健康检查**：定时任务（每 5 分钟）用 test_model 对启用渠道发最小请求；连续失败 N 次且 auto_ban → status=自动禁用 + 通知；恢复探测成功后自动启用。

### 6.3 适配器接口（relay/adaptor）

```go
type Adaptor interface {
    // 下游请求 → 上游请求
    ConvertRequest(ctx *RelayContext, req *dto.GeneralRequest) (upstreamReq any, err error)
    // 执行上游调用（负责 http.Client、代理、超时）
    DoRequest(ctx *RelayContext, req *http.Request) (*http.Response, error)
    // 上游响应 → 下游响应；流式时持续回调写出，返回最终 Usage
    DoResponse(ctx *RelayContext, resp *http.Response) (usage *dto.Usage, err error)
}
```

`RelayContext` 携带：request_id、user/token/channel、模型映射结果、是否流式、下游 ResponseWriter（SSE flusher）、计费累加器。

**协议矩阵**：下游入口（OpenAI / Claude 透传）× 上游适配器（OpenAI / Claude / Gemini）各写一个转换方向；MVP 只实现 OpenAI↔OpenAI，M2 补齐 OpenAI→Claude/Gemini 与 Claude 透传入口。

---

## 7. 请求处理管道（数据面中间件链）

```
RequestID → Recover → CORS → GlobalRateLimit(IP)
  → TokenAuth（key_hash 查 token→user，Redis 缓存 60s，校验状态/过期/IP/模型白名单）
  → ModelRateLimit（user+model 维度令牌桶）
  → QuotaPrecheck（Redis 快照预检，明显不足直接 402，省 DB）
  → 预扣（§5.2 ①）
  → ChannelSelect（§6.2）
  → Relay（适配器转换 → 上游请求 → 流式透传）
  → 结算（§5.2 ③④，异步 goroutine + WaitGroup 保证进程内必执行）
  → AccessLog（slog，一行结构化：request_id/user/model/tokens/quota/latency/upstream_status）
```

**限流参数（Redis Lua 令牌桶）**：默认每用户 60 req/min、每 token 可独立配置、每 IP 未认证端点 20 req/min；流式并发连接数全局上限可配（保护单机 fd/内存）。

**流式转发实现要点**：
- `http.Flusher` 逐 chunk flush，禁用 Gin 缓冲；上游响应 `bufio.Scanner` 按 SSE 行解析。
- 透传同时旁路解析 `usage`（Claude/Gemini 的 usage 位置不同，各适配器自己处理）。
- 上游未返回 usage 时（部分兼容站流式不给）：本地 tokenizer（tiktoken-go / 各协议近似规则）兜底计数，日志标注 `usage_source=estimated`。
- 客户端断连（`ctx.Done()` / write error）：主动 cancel 上游请求，按已收 chunk 结算。

---

## 8. 安全与加密链路（重点需求）

### 8.1 传输层

| 链路段 | 措施 |
|--------|------|
| 下游 → 平台 | 强制 HTTPS：反代（Caddy 自动证书 / Nginx+certbot）终止 TLS，HTTP 301 到 HTTPS，启用 HSTS；TLS ≥ 1.2，仅 ECDHE+AEAD 套件；控制台 Cookie 加 `Secure; HttpOnly; SameSite=Lax` |
| 平台 → 上游 | 仅允许 `https://` base_url（配置白名单可豁免本地调试）；Go http.Client 强制校验证书，**禁止 InsecureSkipVerify**；可为特定渠道配置自定义 CA / mTLS 客户端证书；每渠道可配独立出口代理 |
| 内部 | Redis/PG 仅监听内网或 docker 网络，Redis 设密码，PG 设强口令 + scram-sha-256 |

### 8.2 静态加密与密钥管理

```
主密钥 MASTER_KEY（32 字节，环境变量/KMS 注入，绝不入库入 git）
   │
   ├─ 渠道上游密钥:  AES-256-GCM(key=MASTER_KEY, nonce 随机前置) → channels.api_key_enc
   │                 解密仅在 relay 发请求瞬间，内存中即用即弃
   ├─ 兑换码:        只存 SHA-256(code)，明文仅生成时一次性展示
   ├─ 用户 API Key:  只存 SHA-256(key)，格式 sk-yuki-<32B base62>，前缀明文用于展示
   ├─ 用户密码:      Argon2id (m=64MB, t=3, p=4)
   └─ JWT 签名:      EdDSA，密钥独立于 MASTER_KEY，支持 kid 轮换
```

**MASTER_KEY 轮换**：加密时记录 key_version（密文头部 1 字节），支持新旧双密钥解密、后台批量重加密迁移。

### 8.3 应用层安全

- **认证**：数据面 API Key（常数时间比较 hash）；控制面 JWT access(2h)+refresh(7d, Redis 存储可吊销)；管理接口再校验 role。
- **RBAC**：普通用户 / 管理员 / 超级管理员三级；超管独占：改他人角色、删用户、系统设置。
- **防滥用**：登录/注册/兑换接口按 IP+账号双维度限流 + 失败计数锁定；兑换码枚举防护（code 空间 ≥ 128bit + 限流）。
- **输入防护**：请求体大小上限（默认 10MB）；model 名严格匹配白名单防注入；model_mapping 只允许映射到渠道声明的 models。
- **日志脱敏**：DB 与运行日志不落 API Key 明文/完整 Authorization 头；请求体默认不存，开启调试存档时截断 + 掩码。
- **审计**：管理员改额度/改渠道/封禁/生成兑换码 → audit_logs 记录操作者、前后值、IP。
- **响应头**：不回显任何上游供应商信息（Server 头清洗、错误消息重包装），避免暴露上游身份——下游只认识 Yuki。

### 8.4 错误码规范（对外统一信封）

```json
{ "error": { "message": "...", "type": "yuki_error", "code": "QUOTA_INSUFFICIENT" } }
```
`code` 枚举：`INVALID_API_KEY / QUOTA_INSUFFICIENT / TOKEN_EXPIRED / MODEL_NOT_AVAILABLE / RATE_LIMITED / UPSTREAM_ERROR / UPSTREAM_TIMEOUT`。上游原始错误脱敏后透传 message，绝不带出上游 URL/Key。

---

## 9. 项目结构

```
yuki-platform/
├── cmd/server/main.go              # 入口：装配 config→db→redis→router→graceful shutdown
├── internal/
│   ├── config/                     # 环境变量/YAML 加载与校验
│   ├── model/                      # GORM 实体 + 迁移 + 热点 SQL（原子扣费等）
│   ├── middleware/                 # auth / ratelimit / cors / requestid / logger
│   ├── router/                     # 路由注册（api.go / relay.go / admin.go）
│   ├── controller/                 # 控制台 handler（user / token / redemption / channel / log）
│   ├── service/                    # 业务逻辑（billing / channel / user / redemption / pricing）
│   ├── relay/
│   │   ├── controller.go           # 统一入口 handler + 管道编排
│   │   ├── context.go              # RelayContext
│   │   ├── adaptor.go              # Adaptor 接口 + 注册表
│   │   ├── openai/ claude/ gemini/ azure/
│   │   └── dto/                    # 各协议请求/响应/Usage 结构
│   ├── scheduler/                  # 定时任务：渠道健康检查、日志分区维护、预扣回冲扫描
│   └── common/
│       ├── crypto/                 # AES-GCM / Argon2 / SHA / key 生成
│       ├── logger/                 # slog 封装
│       ├── errors/                 # 统一错误信封
│       └── utils/
├── migrations/                     # SQL 迁移（golang-migrate，GORM AutoMigrate 仅开发期）
├── deploy/
│   ├── Dockerfile                  # 多阶段构建，distroless 运行时
│   ├── docker-compose.yml          # app + postgres + redis + caddy
│   └── caddy/Caddyfile             # TLS 反代
├── docs/
├── .env.example
└── go.mod
```

分层原则：controller 只做参数绑定/校验 → service 承载事务与业务规则 → model 只做数据访问。relay 数据面不 import controller，避免耦合。

---

## 10. 配置项（.env）

```
SERVER_PORT=8080
DATABASE_URL=postgres://yuki:***@db:5432/yuki?sslmode=require
REDIS_URL=redis://:***@redis:6379/0
MASTER_KEY=<base64 32B>            # 渠道密钥加密
JWT_SECRET=<base64 32B>            # EdDSA 签名
CRYPTO_SECRET=<base64 32B>         # 预留字段级加密
INIT_ROOT_PASSWORD=***             # 首次启动创建超管
RATE_LIMIT_USER=60/min
RATE_LIMIT_IP=20/min
RETRY_TIMES=3
QUOTA_PER_UNIT=500000              # 1 USD 对应 quota
REGISTER_ENABLED=true
REGISTER_GIFT_QUOTA=100000
LOG_RETENTION_DAYS=90
```

---

## 11. 可观测性与运维

- **指标（/metrics，Prometheus）**：relay 请求量/延迟分位（按模型、渠道、状态码）、上游错误率、流式首字延迟 TTFT、活跃 SSE 连接数、额度扣减总量、DB/Redis 池状态。
- **追踪**：request_id 贯穿 access log → logs 表 → 响应头 → 上游请求头（`X-Yuki-Trace`），排查客诉一查到底。
- **告警（M2）**：渠道连续失败、上游 5xx 比例突增、单用户消费异常速率。
- **备份**：PG 每日 pg_dump + WAL 归档；MASTER_KEY 离线备份（丢失 = 渠道密钥全部报废，需在运维手册中最高优先级标注）。
- **优雅停机**：SIGTERM → 停止接新请求 → 等待进行中的流式请求完成（上限 30s，超时强制结算已收部分）→ 关 DB/Redis 池。

---

## 12. 迭代路线

### M1 — MVP（跑通核心闭环）
- 用户注册/登录/JWT、API Key 全生命周期
- 渠道 CRUD + OpenAI↔OpenAI relay（流式/非流式、embeddings、/v1/models）
- 计费：预扣-结算-回冲、模型倍率表、兑换码、消费流水
- 管理端：用户/额度/渠道/兑换码/日志
- 安全基线：§8 全部静态加密 + HTTPS 反代 + 限流
- Docker Compose 一键部署

### M2 — 多协议与健壮性
- Claude / Gemini / Azure 适配器，`/anthropic/v1/messages` 透传入口
- 渠道健康检查 + 自动禁用/恢复 + 失败换道重试完善
- 用户 dashboard 统计、渠道权重调优工具
- Prometheus 指标 + 告警规则

### M3 — 规模化
- 日志表分区与归档、多节点部署（无状态 relay 水平扩展）
- OpenAI Responses API、images、audio 协议
- 在线支付渠道抽象（订单状态机，预留 Stripe/易支付）
- 数据面独立部署拆分评估

---

## 13. 关键设计决策记录（ADR 摘要）

| # | 决策 | 理由 |
|---|------|------|
| 1 | 额度事实源在 PG，Redis 仅缓存 | 钱相关的一致性 > 性能；条件 UPDATE 天然防超扣 |
| 2 | 预扣采用"上界估算+事后回冲" | 流式请求用量后置，不预扣会被并发双花 |
| 3 | 兑换码/API Key 只存哈希 | 拖库不泄露可用凭证；渠道密钥因需还原必须可逆，故用 MASTER_KEY AES-GCM |
| 4 | abilities 独立路由表 | 选路 O(1) 索引查询，避免 GIN 扫数组 |
| 5 | 单体起步、包边界即未来服务边界 | 该体量拆微服务是负资产；relay 无状态可日后独立 |
| 6 | 上游错误脱敏重包装 | 平台核心价值之一是隐藏上游身份 |
| 7 | 日志表只增不改 + 按月分区 | 账单可审计，90 天保留可控存储 |
