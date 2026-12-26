[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/development.md) · 简体中文

# 开发与运维

## 本地启动

使用 Node.js 26 和 [package.json](../../package.json) 中的 pnpm 版本。全新检出时将[模板](../../wrangler.toml.template)复制为 `wrangler.toml`。在 Git 忽略的 `.dev.vars` 中设置独立的本地 `ENCRYPTION_KEY`（64 位十六进制）和 `ADMIN_SECRET`。本地密钥登录时移除 Access 变量。部分操作会请求真实平台，请使用测试机器人。

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

打开 `http://localhost:8787`。需要前端热更新时，在另一个终端运行 `pnpm run dev:ui`。Vite 会将 `/api` 代理到本地 Worker。发布前执行 `pnpm run check`、`pnpm test` 和 `pnpm run build`。构建会生成 `dist/` 并运行 Wrangler 模拟部署。[正式部署步骤](deploy.md)

## 请求流程

```mermaid
flowchart LR
    TG[Telegram] -->|Webhook| W[Worker]
    DC[Discord] -->|Interactions| W
    DC <-->|WebSocket| GW[DiscordGateway]
    GW --> C[Commands]
    W --> C
    C --> H[HTTPS]
    W --> G[GroupAgent]
    G --> M[AI]
    G --> K[GitHub]
    G --> D[(D1)]
    GW --> D
    W --> D
    UI[Console] -->|/api| W
    W --> P[Web Push]
    Cron --> W
```

- [frontend/src](../../frontend/src) 包含 React 和 TypeScript 控制台、Tailwind 样式、shadcn/ui 组件和推送 Service Worker。[静态重写规则](../../frontend/public/_redirects)支持直接打开 `/bots` 等页面。
- [shared](../../shared) 定义类型、限制和功能顺序。[命令模块](../../src/commands)使用独立的 D1 命令列表，AI 工具无法调用。
- [Telegram](../../src/telegram.ts) 分别验证稳定回调路径和密钥头。路径取 Token 对 `webhook-path` 计算 HMAC-SHA256 的前 32 个十六进制字符，密钥头使用 `telegram-webhook` 对应的完整结果。已保存域名时，轮换 Token 后会在下一轮定时检查重新注册。日志中不要记录回调地址或密钥头。
- [Discord](../../src/discord) 校验 HTTP 交互的应用 ID 和签名。频道消息由 Gateway 接收。[GroupAgent](../../src/agent) 按 Bot、群和话题排队处理 Telegram 任务。七个只读工具覆盖历史搜索、消息上下文、回复链、文档搜索与读取、Issue 搜索与读取。文档搜索最多返回五项。
- [数据库初始化与清理](../../src/database.ts)、[审核](../../src/moderation)和[管理 API](../../src/admin) 共用 D1。[定时入口](../../src/index.ts)负责清理、Webhook 和 Gateway 维护、群名与文档刷新。

## API 速查

以下路径均以 `/api` 开头。写入请求使用 JSON。密钥模式可以直接使用 `x-admin-auth` 请求头，或在该头中提供密钥并 POST 到 `/api/login`，随后携带签名 Cookie 和 `x-admin-ui: 1`。[Access 模式](deploy.md)需要用户 JWT 和 UI 请求头。请避免把凭据写入终端历史。

| 请求 | 用途 |
| --- | --- |
| `GET /api/summary` | 查看初始化状态、服务、机器人、群组、设置和当前配置版本 |
| `GET /api/settings`、`POST /api/settings` | 读取或部分更新共享配置，省略的字段保持原值。修改知识库时提交完整列表 |
| `PUT /api/bots/<id>` | 携带当前配置版本，分别提交规则、知识库 ID 列表或名称 |
| `POST /api/init?bot=<id>` | 使用当前访问域名注册指定 Telegram Bot |
| `GET /api/status?bot=<id>&verification=1` | 查看回调状态、菜单和验证权限统计 |
| `POST /api/groups/sync`、`POST /api/wiki/sync` | 立即刷新群名或文档缓存 |
| `GET /api/list/messages?author=bot` | 查看已保存的机器人回复，原消息仍在时可见引用 |
| `GET /api/list/reviews?state=pending`、`GET /api/list/verification` | 查询审核或验证记录，可用 `q`、`bot`、`group` 和 `offset` 筛选和分页 |

下方示例用于 `PUT /api/bots/10000`。先读取版本。省略 `group` 时按字段更新默认规则，提供 `group` 时会替换该群的**全部独立设置**。传空规则对象可恢复继承。遇到 409 时重新读取并核对修改。

```json
{
  "version": "replace-with-current-version",
  "group": "-10012000004",
  "rules": { "switches": { "verify": true, "auto": false } }
}
```

## 排查审核和权限问题

- `POST /api/messages/classify` 接受消息列表中仍有正文的 Telegram 消息的 `scope` 和 `mid`。需要开启审核。默认仅返回类别、置信度和原因。传入 `enqueue: true` 和列表中的 `rev` 可将最近 48 小时的疑似广告或诈骗送审并触发通知，同一版本不会重复送审。对非广告消息，在已开启记录和 @ 答疑时传入 `preview: true` 可用实际 AI 服务、只读工具和临时记忆预览回答。预览不会发到群里，也不追加到话题会话。
- `POST /api/reviews/<id>/score` 可为符合条件且缺少评分的待审记录补评。评分本身无法授权删除。
- `GET /api/diagnostics?scope=<bot_id>:<chat_id>` 检查已开启验证的超级群组，返回默认文字权限、慢速模式、成员数量和每页最多 16 个已知账号。将 `next` 作为 `after` 继续读取，直到返回空值。`canSend` 为空表示成员不在群内或权限不可用。`until` 是 Unix 时间戳，零表示无限期限制。附加 `&view=administrators` 查询当前管理员和管理机器人。
- `GET /api/audit` 返回最近 100 条事件，可用 `group`、`scope`、`sender`（平台 ID）、`member`（姓名或用户名）、`mid` 和 `event` 筛选。`since`（含）和 `until`（不含）按事件发生时间筛选，单位为 Unix 秒。将最后一条 ID 作为 `before` 翻页。可对照成员变更操作账号、验证、消息和 AI 决策、审核、封禁、成员检查、删除及重试记录。批量删除回执无法证明每条消息都曾存在。`occurred` 和 `recorded` 使用 Unix 秒。审计可能不完整，不回填历史。参阅[保留策略](moderation.md)。

相关项目 · [cfworker-middleware-telegraf](https://github.com/Tsuk1ko/cfworker-middleware-telegraf)。
