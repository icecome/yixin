# 迟素 Web · V1.0（第一轮 F-01~F-02 + F-04~F-07）

慢社交信件服务的 Web 实现：邮箱注册/登录与身份配置（昵称/插画头像/兴趣标签/时区）、长信书写与服务端自动保存、封装与投递时间解释、寄出与撤回、拆阅回执与引用回信。

## 前端形态：桌面化（进行中）

前端形态已从「页面 = 一屏可滚动文档」改为「进入首页即桌面、每个功能是一个应用」。方案文档在 [`docs/05-desktop/`](docs/05-desktop/README.md)，冲突或过时的旧文档已归档到 [`docs/_deprecated/`](docs/_deprecated/README.md)。

当前代码状态：桌面壳与内置应用图标已落地，用户书签、启动菜单、右键菜单待接入。实施顺序见 [`docs/05-desktop/06-实施路线.md`](docs/05-desktop/06-实施路线.md)。

## 快速开始

```bash
pnpm install
pnpm setup:env     # 首次运行：从 .env.example 生成 apps/api/.env（已存在则跳过）
pnpm db:reset      # 重建 SQLite（apps/api/prisma/dev.db）并播种 3 个用户 + 1 封历史信
pnpm dev           # 同时启动 API(3001) 与 Web(5173)，Web 的 /api 代理到 API
```

`apps/api/.env` 是必需文件：`@prisma/client` 在 `new PrismaClient()` 时直接读 `process.env.DATABASE_URL`，
Prisma CLI（`db push` / `migrate` / `seed`）也只读 `apps/api/.env` 与 `apps/api/prisma/.env`，不读仓库根。
缺失时报 `Environment variable not found: DATABASE_URL`（`schema.prisma:8`）。

打开 http://localhost:5173/login 。

- **注册/登录**：`/register`（需勾选隐私协议）、`/login`；
- **种子账号**（`apps/api/prisma/seed.ts`）：`alice@chisu.test` / `bob@chisu.test`，密码均为 `chisu1234`；
- **开发态身份**：登录页底部可点选种子身份直接进入（不产生登录态，仅本地调试，生产不渲染）。

## 测试

```bash
pnpm test          # API（Vitest + supertest，188 例）+ Web（Vitest + Testing Library，209 例）
pnpm e2e           # 全链路 e2e：自起 API 子进程，用压缩时钟跑完 F-01/F-02 + F-04~F-07
pnpm build         # shared-types → api → web 全量构建（含 tsc strict）
```

`pnpm e2e` 使用独立库 `apps/api/prisma/e2e.db`，不会污染 `dev.db`。

## 目录

```
apps/api                  NestJS 10 + Prisma 5 + SQLite
  prisma/schema.prisma    数据模型（User / RefreshToken / IdempotencyRecord / Letter / ... / ReadReceipt）
  prisma/seed.ts          种子（3 用户含邮箱与密码哈希 + 2 关系 + 1 封历史已送达信）
  src/core/               Clock / Prisma / 错误过滤器 / 请求号 / 守卫（JwtAuthGuard + DevAuthGuard）
  src/core/security/      PasswordService(bcrypt) / TokenService(JWT+refresh 轮换) / RateLimiter
  src/modules/auth/       F-01 注册 / 登录 / refresh / logout / 协议文本
  src/modules/identity/   F-02 GET /me、PATCH /me（身份配置 + 拒照片头像 + IANA 时区）
  src/modules/letter/     信件域（状态机、ETA、权限、回执、DTO、控制器）
  src/modules/delivery/   投递双轨（poller + 补偿扫描），共用 advanceDelivery
  src/modules/dev/        仅非 production 注册的 dev 开关
  swc-register.cjs        本地运行用的 TS 装载钩子（产出装饰器元数据，Nest DI 必需）
apps/web                  Vite + React 18 + TS + CSS Modules
  src/pages/              home（桌面）/ auth（登录/注册）/ profile（身份配置）/ compose / seal / letter-detail / mailbox
  src/components/         展示组件（各自同名 .module.css），含 DesktopShell（桌面壳）与 IllustrationAvatar（12 款插画头像）
  src/features/           auth（api + RequireAuth + AccountMenu）/ session / letters / delivery / desktop（内置应用注册表）
  src/lib/                http（JWT 注入 + 401 静默刷新 + 错误归一）/ query-client / format
packages/shared-types     前后端共享契约（状态机表、ETA 纯函数、撤回规则、认证与身份 DTO 与校验纯函数）
tests/e2e                 全链路 e2e（node + fetch，无浏览器依赖）
docs/05-desktop           桌面化方案（当前有效的前端形态依据）
docs/_deprecated          与桌面化冲突或已过时的文档归档
```

## 环境变量

全部集中在 `apps/api/src/core/config/env.schema.ts`，见 `.env.example`。

装载链路（`apps/api/src/core/config/load-env.ts`）：`bootstrapEnv()` 依次尝试 `apps/api/.env`、
`<repo>/.env`（已存在的进程环境变量优先，不覆盖），再把最终值**回写** `process.env`，
因此 Prisma、`NODE_ENV`、`PORT` 等直读 `process.env` 的模块与 `AppEnv` 同源。

关键项：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | 3001 | API 端口 |
| `DATABASE_URL` | `file:./dev.db` | SQLite 文件（相对 `apps/api/prisma`） |
| `RECALL_WINDOW_MS` | 1800000 | 撤回窗口 |
| `DEV_ETA_SCALE` | 1 | 压缩时钟：把「小时」按比例压成秒（3600 → 30h 变 30s） |
| `SYSTEM_LETTER_ETA_SECONDS` | 180 | 系统笔友固定 ETA |
| `DELIVERY_POLL_INTERVAL_MS` | 1000 | 快轨扫描间隔 |
| `COMPENSATION_INTERVAL_MS` | 60000 | 补偿扫描间隔 |
| `JWT_SECRET` | dev 占位 | **生产必须替换为随机长串** |
| `ACCESS_TOKEN_TTL_SECONDS` | 900 | access token 时效（15min） |
| `REFRESH_TOKEN_TTL_SECONDS` | 2592000 | refresh token 时效（30 天，每次刷新轮换） |
| `BCRYPT_ROUNDS` | 10 | 密码哈希轮数（测试用 4 提速） |
| `AUTH_RATE_LIMIT_WINDOW_MS` / `AUTH_RATE_LIMIT_MAX` | 60000 / 10 | 认证接口限流（0 = 关闭） |
| `DEV_AUTH_ENABLED` | true | 开发态 `x-dev-user` 兜底开关（生产强制关闭） |
| `WEB_PORT` | 5173 | Web dev server 端口 |

## 认证与身份（F-01 / F-02）要点

- **双令牌**：access = JWT（HS256，15min）；refresh = 不透明随机串，**只存 sha256**，每次刷新轮换，重放旧 token 会撤销该用户全部会话。
- **注册幂等**：同邮箱同密码重放返回同一账号（`created=false`）；支持 `Idempotency-Key` 请求头做请求级去重。
- **合规**：未勾选 `acceptedTerms` → 400 `TERMS_NOT_ACCEPTED`；注册即记录 `termsAcceptedAt` / `termsVersion`。
- **限流**：`/auth/register` 与 `/auth/login` 按 `IP + email` 滑动窗口计数，超限 429 `RATE_LIMITED`（响应带 `Retry-After`）。
- **拒真实照片**：`avatarKey` 只接受 `AVATAR_PRESETS` 的 12 个插画 key；URL / `data:image` / `*.jpg` → 400 `AVATAR_NOT_ALLOWED`。
- **IANA 时区**：`Intl.DateTimeFormat` 校验，偏移量写法（`+08:00`）与虚构时区（`Mars/Base`）一律 400 `TIMEZONE_INVALID`。
- **未登录回跳**：`RequireAuth` 把未登录访问重定向到 `/login?next=<原路径>`，登录/配置完成后回原页面。

## 已知边界

- 本轮仅收件 / 寄出 / 草稿三个信箱 tab（F-09 五 tab 不在范围内）。
- 未实现：F-03 系统笔友分配、F-08 独立在途页、F-09~F-12、内容审核、站内通知、附件、Admin。
- token 存 `localStorage`（MVP 简化）；生产建议 HttpOnly Cookie + CSRF token，store 接口已预留切换点。
