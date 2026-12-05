# Yuki Platform

[![CI](https://github.com/FGPLAY-Code/yuki-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/FGPLAY-Code/yuki-platform/actions/workflows/ci.yml)

一个 LLM API 开放平台网关：平台不本地部署模型，从上游供应商获取模型能力，向下游用户统一分发，核心职责是**额度管理**与**加密链路**。

- 下游：OpenAI 兼容协议（chat 流式/非流式、embeddings、models）
- 上游：OpenAI / OpenAI 兼容站（Azure、Claude、Gemini 适配器在 M2）
- 计费：`1 USD = 500,000 quota`，预扣 → 转发 → 结算 → 回冲
- 风格：Windows 11 Fluent × Minimalism × Dark

## 仓库结构

```
docs/      设计与架构文档（前后端设计稿）
server/    Go 1.27 · Gin · GORM · PostgreSQL 16 · Redis 7
web/       React 19 · Vite · Tailwind v4 · shadcn 定制 Fluent 主题
```

## 当前进度（M1 已闭环）

- 注册/登录/JWT 刷新、API Key 全生命周期、RBAC
- 渠道 CRUD + 权重/优先级路由 + 健康探活 + 自动禁用
- OpenAI 兼容 relay：流式/非流式、模型映射、失败换道重试
- 预扣/结算/回冲 + Redis hold 崩溃恢复 + 消费流水
- 兑换码批量生成/兑换/作废、管理端用户/额度/渠道/计价/日志/统计/设置/审计
- 前端 14 个页面全部接真实 API（无 mock），管理区懒加载，中英双语（zh-CN / en-US）
- Dockerfile（后端 distroless + 前端 nginx 同域反代）+ Compose + Caddy + SQL 迁移
- 密钥轮换：JWT kid 双公钥过渡、`reencrypt` 批量迁移渠道密文

## 快速开始

```bash
# 后端
cd server
cp .env.example .env
go run ./cmd/server genkeys      # 把输出填进 .env
go run ./cmd/server              # :8080

# 前端
cd ../web
npm install
npm run dev                      # :5173，/api 默认代理到 18080，可用 VITE_API_TARGET 覆盖
```

详细说明：[server/README.md](server/README.md) · [web/README.md](web/README.md)
设计与决策：[docs/backend-design.md](docs/backend-design.md) · [docs/frontend-design.md](docs/frontend-design.md)

## 测试与 CI

```bash
cd server && go vet ./... && go test ./...
cd web && npm run build
```

GitHub Actions 会在 `main` 的 push / PR 上运行：

- Backend：`gofmt` 检查、`go vet`、`go test`、`go build`
- Frontend：`npm ci`、`tsc --noEmit` + `vite build`
- Docker：构建后端与前端镜像，验证部署链路可用

一键部署（需要 Docker）：

```bash
cd server
cp .env.example .env && go run ./cmd/server genkeys   # 把输出填进 .env
docker compose -f deploy/docker-compose.yml up -d --build
# 打开 http://localhost:8080
```

端到端冒烟（需要运行中的 PostgreSQL/Redis + mock 上游）：

```bash
cd server
node tools/mock-upstream.mjs &
set -a && . .env && set +a
node tools/smoke.mjs
```

## 后续

- **M2 已全部完成**：Claude/Gemini/Azure 适配器、Anthropic 透传、协议探活、Prometheus 指标与告警规则、Playground、SSE 通知、管理总览实时刷新、高级统计、渠道权重调优建议、Light 主题、Reveal hover 全量
- M3：在线支付、日志分区、多节点、Responses API、images/audio、PWA、Sentry