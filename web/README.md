# Yuki Platform · Web

React 19 + Vite + Tailwind v4 控制台前端，已连接 `server/` 的 M1 API（无 mock 数据）。

## 本地运行

```bash
cd web
npm install
npm run dev            # http://localhost:5173
```

Vite 默认把 `/api` 代理到 `http://localhost:18080`（本机后端端口）。如后端端口不同：

```bash
VITE_API_TARGET=http://localhost:8080 npm run dev
```

登录使用后端账号：本地种子超管由 `server/.env.local` 的 `INIT_ROOT_*` 创建；普通用户可在 `/register` 自助注册。

## 构建与同域部署

```bash
npm run build                                  # 产物在 dist/
docker build -t yuki-platform-web .            # nginx 静态站点 + /api、/v1 反代
```

`Dockerfile` 是两阶段构建（Node 22 → nginx 1.27），`nginx.conf` 负责：

- SPA 路由回退与 `assets/` 长缓存
- `/api/` 反代到 `app:8080`（refresh cookie 同域）
- `/v1/` 反代并关闭 `proxy_buffering`，保证 SSE 流式输出不被缓冲
- `/healthz` 供容器健康检查

在 `server/deploy/docker-compose.yml` 中作为 `web` 服务接入，默认对外端口 `8080`（`WEB_PORT` 可覆盖）。

## 认证模型

- access token 持有在内存（不落 localStorage），refresh token 是 HttpOnly cookie，路径 `/api/user`
- 页面刷新时调用 `/api/user/refresh` 静默恢复会话
- 任意 API 401 → 单飞刷新后重放一次；刷新失败清状态并回到登录页
- 管理区路由守卫 + 菜单按后端 `role` 渲染；后端仍是最终权限边界

## 代码入口

| 文件 | 作用 |
|------|------|
| `src/lib/api-client.ts` | ky 实例、token 注入、401 刷新、统一 ApiError |
| `src/lib/api.ts` | 所有 REST 端点（user / admin / public） |
| `src/lib/adapters.ts` | 后端 snake/int 状态 → UI 展示模型 |
| `src/types/backend.ts` | 后端 DTO 类型镜像 |
| `src/stores/auth.ts` | 会话状态、bootstrap、登录/注册/登出 |
| `src/i18n/index.ts` | 中英双语初始化、语言持久化（`yuki-language`）、`<html lang>` 同步 |
| `src/features/*` | 页面，数据通过 TanStack Query 获取 |

## 国际化

- 源语言 `zh-CN`，英文 `en-US`；命名空间 `common`（外壳/认证/共享）、`user`、`admin`（页面文案）
- 语言在「个人设置 → 界面」切换，写入 `localStorage`，刷新后保持
- 日期/数字使用 `Intl` 跟随 `i18n.language`；金额锚定 USD，不随语言变化
- 开发模式下缺失的 key 会以 `[i18n] missing key: ...` 打到控制台

## 检查

```bash
npx tsc --noEmit
npm run build
```