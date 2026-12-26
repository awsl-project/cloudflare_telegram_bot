[Cloudflare Bot Console](../../README.zh-CN.md) · [English](../en/deploy.md) · 简体中文

# 部署到 Cloudflare Workers

以下步骤用于**全新安装**。已有 Worker 或数据库请先看[升级迁移](upgrade.md)。只想在本机运行可以直接看[开发与运维](development.md)。

## 1. 准备项目

使用 Node.js 26 和 [package.json](../../package.json) 指定的 pnpm 版本。用 Wrangler 登录目标 Cloudflare 账号，也可以在终端设置限定权限的 `CLOUDFLARE_API_TOKEN`。

```bash
git clone https://github.com/awsl-project/cloudflare-bot-console.git
cd cloudflare-bot-console
pnpm install --frozen-lockfile
cp wrangler.toml.template wrangler.toml
pnpm exec wrangler login
pnpm exec wrangler d1 create cloudflare-bot-console-db
```

编辑已被 Git 忽略的 `wrangler.toml`。在现有的 `[[d1_databases]]` 段中保留 `binding = "DB"`，将[创建 D1](https://developers.cloudflare.com/d1/get-started/) 返回的 UUID 写入 `database_id`。同一数据库只保留一份绑定。确认 Worker 名称可用，如需自定义域名，启用并修改 `routes`。

保留 `[assets]`、处理 Telegram 话题和 Discord 频道会话的 [`AGENT` 绑定](architecture.md)及其迁移标签。整个应用只用一个每 15 分钟触发的定时器。使用管理密钥登录时，保持两项 Access 变量为注释状态。

## 2. 部署并设置密钥

在私密终端用 `openssl rand -hex 32` 生成加密密钥。**先备份到密码管理器**，再粘贴到第一个密钥输入提示。管理密钥单独生成。两者都不要写入 TOML、Git 或构建日志。

```bash
pnpm run check
pnpm test
pnpm run build
pnpm run deploy
pnpm exec wrangler secret put ENCRYPTION_KEY
pnpm exec wrangler secret put ADMIN_SECRET
```

[Worker 密钥](https://developers.cloudflare.com/workers/configuration/secrets/)会跨部署保留。直接替换加密密钥会导致已有凭据无法解密。

| 配置 | 设置位置 | 用途 |
| --- | --- | --- |
| `ENCRYPTION_KEY` | Worker 密钥 | 64 位十六进制字符串，用于加密 D1 配置 |
| `ADMIN_SECRET` | Worker 密钥 | 管理登录、会话签名和历史成员身份迁移。使用 Access 时也要保留 |
| `CF_ACCESS_TEAM_DOMAIN`、`CF_ACCESS_AUD` | 可选，成对写入 `[vars]` | Access 团队域名和应用受众标识 |
| 平台 Token、AI 地址、模型、API 密钥、可选 GitHub Token 和推送联系方式 | 控制台 | 保存在 D1，机器人名称、规则和群组分配也由 D1 管理 |

打开部署地址并登录，按提示点击「初始化」，然后[接入机器人](bots.md)。无需在 TOML 中填写 Telegram 回调域名。

## 3. 可选的 Cloudflare Access

用一个自托管 Access 应用保护整个域名，只允许管理员登录。获准进入的用户都有完整管理权限。配置[路径策略](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)，在已有的 `[vars]` 段加入以下两项，然后重新部署。

```toml
CF_ACCESS_TEAM_DOMAIN = "https://your-team.cloudflareaccess.com"
CF_ACCESS_AUD = "your-application-audience"
```

| 路径 | Access 设置 |
| --- | --- |
| `/webhook/discord` | 允许 Discord 交互，Worker 验证请求签名 |
| `/webhook/telegram/*` | 允许 Telegram 回调，Worker 继续校验密钥头 |
| `/manifest.webmanifest`、`/icon.svg`、`/icon-192.png`、`/icon-512.png`、`/apple-touch-icon.png` | 逐个精确放行，供安装 PWA 使用 |
| 其他路径，包括 `/`、`/api/*` 和 `/sw.js` | 要求登录 |

用未登录窗口检查。访问控制台应进入 Access 登录，图标可直接加载，GET 请求 `/webhook/telegram/check` 应返回 404。若回调跳转到登录页，先修正路径策略再初始化。

Access 模式会验证用户 JWT，并要求 API 请求携带 `x-admin-ui: 1`。网页自动添加这个请求头。管理密钥无法绕过 Access。只配一项会阻止管理访问。两项都移除后恢复密钥登录，签名的 HttpOnly Cookie 有效期为 12 小时。[退出 Access](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) 可能同时结束其他应用的会话。

## 4. 可选的 GitHub Actions

首次部署和两个 Worker 密钥设置完成后，在自己的仓库设置账号 ID、拥有所需 Worker、D1 和域名权限的 Cloudflare Token，以及完整生产 TOML。

```bash
gh secret set CLOUDFLARE_ACCOUNT_ID
gh secret set CLOUDFLARE_API_TOKEN
gh secret set WRANGLER_TOML < wrangler.toml
```

每次修改生产 TOML 后重跑最后一行。[CI 工作流](../../.github/workflows/ci.yml)会在 PR 上执行类型检查、测试和模拟构建。推送到 `main` 或在该分支手动运行还会部署。[线上检查工作流](../../.github/workflows/observe.yml)会核对指定的资源名称和绑定。如修改了资源名或没有使用 Access，需相应调整检查条件。
