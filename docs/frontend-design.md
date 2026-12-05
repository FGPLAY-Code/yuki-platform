# Yuki Platform 前端设计文档

> 版本：v0.1（规划稿） · 日期：2026-12-05
> 设计基线：**Windows 11 Fluent Design + Minimalism + Dark Mode**
> 品牌三色：雪藤紫 `#B9A7E6`（主）· 夜樱粉 `#F5B8CB`（点缀）· 雪青蓝 `#9CC8F5`（辅）

---

## 1. 技术选型

| 层面 | 选型 | 说明 |
|------|------|------|
| 框架 | React 19 + TypeScript 5.7+ | strict 模式 |
| 构建 | Vite 6 | SWC，dev 秒起 |
| 路由 | React Router 7（framework-less 模式） | 嵌套布局 + 角色守卫路由 |
| 样式 | Tailwind CSS v4 + shadcn/ui（定制） | `@theme` token 化，Fluent 风主题全部走 CSS 变量 |
| 动效 | motion（framer-motion 继任） | Fluent motion 规范落地 |
| 数据层 | TanStack Query v5 | 服务端状态、缓存、失效重取 |
| 客户端状态 | Zustand | UI 状态（侧栏、全局额度快照、命令面板） |
| HTTP | ky / fetch 封装 | JWT 自动刷新拦截器、统一错误信封解析 |
| 图表 | Recharts | 用量趋势、消费构成，主题化三色 |
| i18n | react-i18next | zh-CN（默认）/ en-US |
| 表单 | react-hook-form + zod | 与后端 DTO 共享校验规则思路 |
| 通知 | sonner（Fluent 化定制） | Toast 走亚克力样式 |
| 代码 | ESLint + Prettier + husky | CI 前置检查 |

**应用形态：单应用双角色。** 一个 SPA，登录后按 `role` 解锁 `/admin` 路由分区；设计系统、鉴权、API 层完全复用。

---

## 2. 设计系统（Fluent × Minimalism × Dark）

### 2.1 设计原则

1. **层级即深度**：Win11 的 Mica/Acrylic 思路——不用重阴影，用「背景色阶 + 1px 微光边框」表达层级。
2. **克制用色**：界面主体是带紫调的深灰中性色；雪藤紫只做交互主色，夜樱粉**只出现一处/一屏**（当前激活项、关键 CTA、余额高亮），雪青蓝做信息/链接的冷调平衡。三色同屏出现时遵循 60-30-10 的视觉配比（中性 60 / 紫 30 / 粉+蓝 10）。
3. **内容优先**：Minimalism——无装饰性插图堆砌，数据表格和数字本身就是界面主角；留白慷慨（卡片内边距 ≥ 20px，区块间距 ≥ 24px）。
4. **动效有意义**：只做状态转场（钻入/浮出/展开），不做无意义弹跳；全部动效 ≤ 300ms。

### 2.2 色彩 Token（Dark 基准）

#### 品牌色

| Token | 值 | 用途 |
|-------|-----|------|
| `--primary` | `#B9A7E6` 雪藤紫 | 主按钮、选中态、焦点环、品牌元素 |
| `--primary-hover` | `#C6B7EC` | 主色悬停（提亮 8%） |
| `--primary-active` | `#A996DC` | 主色按下（压暗 8%） |
| `--primary-fg` | `#1C1726` | 主色上的文字（深紫墨，对比度 > 7:1） |
| `--primary-subtle` | `rgba(185,167,230,.12)` | 主色浅底（选中行背景、tag 底色） |
| `--accent` | `#F5B8CB` 夜樱粉 | 强调点缀：激活指示条、余额数字、Badge、图表高亮系列 |
| `--accent-subtle` | `rgba(245,184,203,.12)` | 粉色浅底 |
| `--info` | `#9CC8F5` 雪青蓝 | 链接、信息提示、次级数据系列、图表冷色 |
| `--info-subtle` | `rgba(156,200,245,.12)` | 蓝色浅底 |

#### 语义色（Dark 模式下均提亮饱和，与三色同一明度区间）

| Token | 值 | 用途 |
|-------|-----|------|
| `--success` | `#7BD8A5` | 成功、渠道健康、已支付 |
| `--warning` | `#EFC271` | 警告、额度不足预警、渠道降权 |
| `--danger` | `#F07B8E` | 错误、删除、封禁（比夜樱粉更深更红，明确区隔） |

> 夜樱粉做点缀、danger 做语义，两者色相接近但明度/饱和拉开（粉是 pastel，danger 偏正红），且使用场景永不重叠。

#### 中性色阶（紫调深灰，Mica 层级）

| Token | 值 | 角色（Win11 材质对应） |
|-------|-----|------|
| `--bg-base` | `#16151B` | 最底层页面背景（Mica base） |
| `--bg-layer` | `#1E1D25` | 侧栏 / 内容区背景（Layer） |
| `--bg-card` | `#25232D` | 卡片、表格容器（Card） |
| `--bg-elevated` | `#2C2A36` | 悬浮层：下拉、弹窗、Toast（Flyout） |
| `--bg-input` | `#1A1920` | 输入框底（比卡片更凹，Fluent 特征） |
| `--border` | `#35333F` | 常规描边 |
| `--border-subtle` | `rgba(255,255,255,.06)` | 卡片顶部 1px 内高光 |
| `--fg` | `#F2EFF7` | 主文字（微紫白） |
| `--fg-secondary` | `#A9A4B5` | 次级文字 |
| `--fg-tertiary` | `#6F6A7D` | 占位符、禁用、时间戳 |

#### 材质（Acrylic）

```css
--acrylic: rgba(30, 29, 37, .72);   /* + backdrop-filter: blur(24px) saturate(1.4) */
```
用于：顶栏、Dialog、DropdownMenu、Command Palette（Ctrl+K）。Minimalism 原则下**只用在这四处**，其余一律实色。

### 2.3 字体与排版

```css
--font-sans: "Segoe UI Variable Text", "Segoe UI", -apple-system,
             "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
--font-mono: "Cascadia Code", "JetBrains Mono", Consolas, monospace;
```

| 层级 | 规格 | 用途 |
|------|------|------|
| Title | 28px / 600 / -0.2px | 页面标题（Win11 Settings 风格大标题） |
| Subtitle | 20px / 600 | 区块标题 |
| Body | 14px / 400 / line-height 1.6 | 正文（Fluent 基准 14px） |
| Caption | 12px / 400 | 辅助说明、时间戳 |
| Data | mono 13–32px | API Key、额度数字、表格数值列（等宽 + `tabular-nums`） |

额度大数字用 28–32px mono，夜樱粉色，是仪表盘的第一视觉焦点。

### 2.4 圆角 · 阴影 · 描边

- 圆角：卡片/Dialog `8px`（Win11 标准）、控件 `6px`、Badge/Tag `4px`、头像/大容器 `12px`。
- 阴影（悬浮层才用，两级足够）：
  ```css
  --shadow-flyout: 0 8px 24px rgba(0,0,0,.36), 0 2px 6px rgba(0,0,0,.24);
  --shadow-card:   0 1px 2px rgba(0,0,0,.2);   /* 卡片几乎不用阴影，靠色阶 */
  ```
- 描边：所有面 1px `--border`；卡片附加顶部内高光 `inset 0 1px 0 var(--border-subtle)`（Fluent 的"光从上方来"）。
- 焦点环：`2px solid var(--primary)`，offset 2px——键盘导航一等公民。

### 2.5 Fluent 交互特征（定制重点）

| 特征 | 实现 |
|------|------|
| **NavigationView 激活指示条** | 侧栏当前项左侧 3×16px 夜樱粉圆角竖条，切换时高度弹性过渡（scaleY 弹簧），这是全应用唯一常驻的粉色 |
| **Reveal hover** | 列表项/侧栏项悬停时径向渐变高光跟随鼠标（`background: radial-gradient(circle at var(--mx) var(--my), rgba(255,255,255,.06), transparent 60%)`），CSS 变量由 JS 注入 |
| **按钮 press 效果** | 按下 scale(0.98) + 亮度微降，120ms 回弹 |
| **Acrylic flyout** | 下拉/弹窗出现时 blur 背景 + 从锚点 8px 位移浮入 |
| **Toggle Switch** | Fluent 样式：轨道描边、滑块按下时拉长 |
| **钻入转场** | 路由切换内容区 opacity 0→1 + translateY 8px→0，200ms `cubic-bezier(.33,0,.2,1)`（Fluent standard curve） |

动效时长规范：micro（hover/press）100–150ms · 常规转场 200–250ms · Dialog/钻入 300ms；一律尊重 `prefers-reduced-motion`。

### 2.6 Token 落地（Tailwind v4 `@theme`）

```css
/* styles/tokens.css —— 唯一色彩事实源，禁止组件内写死 hex */
@theme {
  --color-primary: #B9A7E6;
  --color-primary-hover: #C6B7EC;
  --color-primary-active: #A996DC;
  --color-primary-fg: #1C1726;
  --color-primary-subtle: rgba(185, 167, 230, .12);
  --color-accent: #F5B8CB;
  --color-accent-subtle: rgba(245, 184, 203, .12);
  --color-info: #9CC8F5;
  --color-info-subtle: rgba(156, 200, 245, .12);
  --color-success: #7BD8A5;
  --color-warning: #EFC271;
  --color-danger: #F07B8E;

  --color-bg-base: #16151B;
  --color-bg-layer: #1E1D25;
  --color-bg-card: #25232D;
  --color-bg-elevated: #2C2A36;
  --color-bg-input: #1A1920;
  --color-border: #35333F;
  --color-fg: #F2EFF7;
  --color-fg-secondary: #A9A4B5;
  --color-fg-tertiary: #6F6A7D;

  --radius-card: 8px;
  --radius-control: 6px;
  --font-sans: "Segoe UI Variable Text", "Segoe UI", -apple-system,
               "PingFang SC", "Microsoft YaHei UI", sans-serif;
  --font-mono: "Cascadia Code", "JetBrains Mono", Consolas, monospace;
}
```

主题策略：**M1 仅 Dark**（设计基线即暗色）；token 全部变量化，Light 主题日后只需新增一组 `:root[data-theme="light"]` 覆盖值，组件零改动。

---

## 3. 应用布局（Win11 Settings 式外壳）

```
┌────────────────────────────────────────────────────────────┐
│ ◈ Yuki Platform        [搜索模型/功能 Ctrl+K]      ◐  🔔  ◕ │ ← 顶栏 48px 亚克力
├──────────┬─────────────────────────────────────────────────┤
│ 仪表盘    │  仪表盘                                          │
│ ▎API 密钥 │  ┌───────────┐ ┌───────────┐ ┌───────────┐      │
│  用量日志 │  │ 剩余额度    │ │ 今日消费    │ │ 总请求数   │      │
│  模型价格 │  │ $12.45 ◕  │ │ $0.83     │ │ 1,204     │      │ ← 统计卡（余额用夜樱粉）
│  充值兑换 │  └───────────┘ └───────────┘ └───────────┘      │
│  ──────  │  ┌───────────────────────┐ ┌───────────────┐    │
│  个人设置 │  │ 30 天消费趋势  ▁▃▅▂▇▃   │ │ 模型消费占比 ◔ │    │
│          │  └───────────────────────┘ └───────────────┘    │
│ ──管理──  │  ┌──────────────────────────────────────────┐   │
│  用户管理 │  │ 最近请求（表格：时间/模型/tokens/额度/状态）  │   │
│  渠道管理 │  └──────────────────────────────────────────┘   │
│  …       │                                                 │
├──────────┤                                                 │
│ ◕ yuki   │  ← 侧栏 240px（可折叠至 48px 图标态）              │
└──────────┴─────────────────────────────────────────────────┘
```

- **侧栏**：`--bg-layer`，分组标题 12px 大写灰字；用户区与管理员区用分隔线分开，管理员项仅 role 达标可见；激活项 = 粉色指示条 + `--primary-subtle` 底。
- **顶栏**：亚克力悬浮，右侧为主题切换（预留）、通知（M2）、用户菜单。
- **Ctrl+K 命令面板**：Win11 搜索体验——跳页面、搜模型价格、快速创建 Key。
- **内容区**：`--bg-base` 上铺卡片，最大宽度 1280px 居中，页面标题遵循 Win11 Settings 的「大标题 + 副标题」排版。

---

## 4. 页面清单与路由

### 4.1 路由表

```
/login                      登录
/register                   注册
/                           → /dashboard

── 用户区（auth 守卫）────────────────────────
/dashboard                  仪表盘：余额卡、消费趋势、最近请求
/keys                       API 密钥：列表、创建（明文仅展示一次+复制）、编辑限额/模型/IP、删除
/logs                       用量日志：虚拟滚动表格，按模型/时间/类型过滤，行展开看详情
/pricing                    模型广场：模型卡片网格（价格、倍率、可用渠道状态），搜索过滤
/billing                    充值兑换：兑换码输入、充值记录、（M3：在线支付）
/settings                   个人设置：资料、改密、语言、注销

── 管理区（role ≥ admin 守卫）─────────────────
/admin/overview             平台总览：今日消费/请求、用户增长、渠道健康墙、异常告警
/admin/users                用户管理：表格+搜索，改额度/分组/封禁（Dialog 二次确认+审计提示）
/admin/channels             渠道管理：列表（健康状态灯）、创建/编辑（密钥输入后不回显）、测试按钮、权重/优先级调整、启停
/admin/pricing              计价管理：模型倍率编辑表格，行内编辑+保存
/admin/redemptions          兑换码：批量生成（数量/面额）→ 结果一次性展示+导出 CSV、作废
/admin/logs                 全平台流水 + 审计日志 Tab
/admin/settings             站点设置：注册开关、赠送额度、限流参数、公告
```

### 4.2 关键页面交互设计

**创建 API Key（Dialog）**
1. 命名 + 额度上限（可选 unlimited）+ 过期时间 + 模型白名单（多选 Command）+ IP 限制（可选）
2. 创建成功 → 全屏级 Dialog 展示明文 key（mono 大字 + 复制按钮 + 夜樱粉警示条「仅此一次展示」），关闭后不可再见。

**渠道编辑（管理区最复杂表单）**
- 分步式单页：基本信息 → 协议类型（卡片单选：OpenAI / Azure / Claude / Gemini / 自定义，各配 logo 灰度图标）→ 密钥（password input，已存渠道显示 `•••• 已配置`，留空=不修改）→ 模型（从协议类型带出常用模型 checkbox 快捷集 + 手动添加）→ 权重/优先级/分组
- 「测试」按钮：真实调用后端探活，展示延迟 + 返回样例，成功绿点/失败红点写入列表健康灯。

**仪表盘余额卡**
- 剩余额度大数字（mono 32px 夜樱粉）+ 美元等值 + 今日消费环比 sparkline；额度 < 阈值时卡片描边转 warning 色并提示充值。

**日志表格**
- TanStack Virtual 虚拟滚动（万级行流畅）；列：时间 / 模型 / 输入·输出 tokens / 消费额度 / 渠道（仅管理） / 状态 / request_id（点击复制）；行点击 → 右侧 Drawer 展示完整详情。

---

## 5. 与后端的对接约定

| 事项 | 约定 |
|------|------|
| API 信封 | 后端统一 `{ error: { message, code } }`；前端 axios 拦截器把 `code` 映射为 i18n 文案，`QUOTA_INSUFFICIENT` 全局弹窗引导充值 |
| 鉴权 | access JWT 2h 内存持有 + refresh 7d httpOnly cookie；401 → 静默刷新重放，刷新失败 → 登出跳转 |
| 额度同步 | 每次 relay 响应头 `X-Yuki-Quota-Remaining` 由 playground/调试工具回写全局 store；控制台页依赖 Query 失效重取 |
| 时间/数字 | 后端一律 UTC ISO8601 + int64 quota；前端 `Intl.DateTimeFormat`（跟随语言）与 `formatQuota()`（quota → `$x.xx`，千分位）统一格式化，**禁止组件内自行换算** |
| 类型共享 | 后端 DTO → 前端 `types/api.ts` 手写镜像（M1）；M2 评估 OpenAPI 生成 |
| SSE | playground 流式调试用原生 `fetch` + `ReadableStream` 解析（不引 EventSource，需要 POST） |

---

## 6. 工程结构

```
web/
├── src/
│   ├── app/
│   │   ├── router.tsx           # 路由表 + auth/role 守卫
│   │   ├── providers.tsx        # QueryClient / i18n / Toaster / Theme
│   │   └── main.tsx
│   ├── components/
│   │   ├── ui/                  # shadcn 定制基件（button/card/dialog/table/tabs/
│   │   │                        #   input/select/switch/drawer/command/toast...）
│   │   ├── layout/              # AppShell / Sidebar / Topbar / PageHeader
│   │   └── shared/              # QuotaText / CopyableSecret / StatusDot /
│   │                            #   ModelBadge / EmptyState / RevealItem
│   ├── features/
│   │   ├── auth/                # {api.ts, hooks.ts, pages/}
│   │   ├── dashboard/
│   │   ├── keys/
│   │   ├── logs/
│   │   ├── pricing/
│   │   ├── billing/
│   │   └── admin/               # users / channels / redemptions / settings 子模块
│   ├── lib/
│   │   ├── api-client.ts        # ky 实例 + 拦截器
│   │   ├── sse.ts               # 流式解析工具
│   │   ├── format.ts            # formatQuota / formatDate / tokens
│   │   └── utils.ts
│   ├── stores/                  # zustand: useUIStore / useAuthStore
│   ├── styles/
│   │   ├── tokens.css           # §2.6 设计 token（唯一色彩事实源）
│   │   ├── globals.css          # Tailwind 入口 + 基元样式
│   │   └── fluent.css           # reveal/指示条/亚克力等 Fluent 特征类
│   ├── i18n/
│   │   ├── index.ts
│   │   └── locales/{zh-CN,en-US}/{common,user,admin}.json
│   └── types/api.ts
├── index.html
├── vite.config.ts               # /api 代理到后端 :8080
└── package.json
```

约定：feature 内部自包含（api/hooks/pages/components），跨 feature 复用必须上提到 `components/shared` 或 `lib`；`components/ui` 只接受 token 变量，禁止业务逻辑。

---

## 7. i18n 规范

- 命名空间：`common`（通用动作/状态/时间）、`user`（用户区）、`admin`（管理区）。
- zh-CN 为源语言，key 用英文语义（`keys.create.dialog.title`）；错误码文案集中 `common.errors.*`。
- 数字/日期/货币全部 `Intl` API 跟随 locale；quota 的美元等值固定 `$`（锚定 USD 是业务事实，不随语言变）。

---

## 8. 迭代路线（与后端 M1–M3 对齐）

### M1 — 核心闭环（跟随后端 M1）
- 设计系统落地：tokens.css + shadcn 全套基件 Fluent 化 + AppShell（侧栏/顶栏/路由守卫/转场）
- 登录注册、仪表盘（三卡+趋势图+最近请求）、API 密钥全生命周期、用量日志表、模型价格页、兑换充值
- 管理区：用户管理、渠道管理（含测试）、兑换码生成、计价编辑、平台流水、站点设置
- i18n 双语基线、Docker 构建（nginx 静态 + /api 反代同域部署）

### M2 — 体验深化
- 在线调试（已调整）：不保留独立 Playground 页面，改为 API Key 创建成功页的 ready-to-run curl + 文档端点示例 + 请求日志排错，避免「网站上能跑」但用户集成仍失败
- Ctrl+K 命令面板、通知中心（WebSocket/SSE 推送渠道告警）
- 管理总览实时化、用户 dashboard 高级统计、Reveal hover 全量铺开
- Light 主题（token 覆盖组）

### M3 — 规模化
- 在线支付收银台（Stripe/易支付）、发票信息
- 移动端响应式完善（侧栏抽屉化）、PWA
- 前端埋点与错误监控（Sentry）

---

## 9. 关键设计决策记录（ADR 摘要）

| # | 决策 | 理由 |
|---|------|------|
| 1 | Tailwind + shadcn 定制而非 Fluent UI 官方库 | 三色主题深度定制自由度最大，包体积小，Minimalism 需要"减法"而官方库是"微软味加法" |
| 2 | 夜樱粉全局唯一常驻点是侧栏激活指示条 + 余额数字 | 点缀色稀缺使用才有高级感；滥用会变"粉色主题"偏离 Fluent 冷静基调 |
| 3 | 中性色带紫调而非纯灰 | 与主色同色相家族，暗色下整体更"融"，是 Win11 Mica  tint 的做法 |
| 4 | Dark only 起步、token 变量化预留 Light | 基线即 Dark；变量化让补 Light 主题成本 ≈ 0 |
| 5 | 单应用双角色 | 共享鉴权/设计系统/部署；admin 用路由守卫 + 懒加载 chunk 隔离，权限泄露面由后端兜底 |
| 6 | 额度展示统一 formatQuota()，美元锚定 | quota int64 对用户无意义，$ 等值直观；格式化收口防各处换算不一致 |
| 7 | danger 与夜樱粉色相区隔（#F07B8E vs #F5B8CB） | 语义色误读是可用性事故，粉=愉悦点缀、红=破坏性操作必须一眼可辨 |
