<div align="center">
  <img src="frontend/public/icon-192.png" width="76" alt="">
  <h1>Cloudflare Bot Console</h1>
  <p><a href="README.md">English</a> · <strong>简体中文</strong></p>
  <p>在 Cloudflare Workers 上部署一个控制台，统一管理多个 Telegram Bot 和一个 Discord 应用。</p>
  <p><a href="docs/zh-CN/deploy.md">部署指南</a> · <a href="docs/zh-CN/bots.md">接入机器人</a> · <a href="docs/zh-CN/upgrade.md">升级迁移</a> · <a href="https://github.com/awsl-project/cloudflare-bot-console/releases/latest">最新版本</a></p>
</div>

![工作概览展示近 24 小时的消息趋势和来自 Telegram、Discord 的待审核消息](docs/images/overview-zh-CN.png)

## 能做什么

| 场景 | Telegram | Discord |
| --- | --- | --- |
| 使用命令 | 支持 `/start`、`/ping` 和自定义命令，关闭群功能后仍可使用 | 在启用斜杠命令的频道使用 `/ping` 和自定义命令 |
| 配置规则 | 每个 Bot 有默认规则，个别群聊可单独调整 | 按服务器和频道分别开关功能 |
| 处理疑似广告 | 忽略、标记误报、确认删除或封禁 | 忽略、标记误报或删除单条消息 |
| 回答问题 | 结合群聊记录、GitHub 文档和 Issue，支持 @ 答疑和自动答疑 | 可通过自定义命令查询外部服务 |
| 新人入群 | 双语欢迎、超级群组入群验证 | — |

控制台支持简体中文和英文，可安装到手机主屏幕并接收审核通知。截图中的账号、群组和消息均为演示数据。

| Telegram 机器人 | 群聊独立规则 | Discord 频道 |
| :---: | :---: | :---: |
| ![Telegram 机器人的管理入口](docs/images/bot-zh-CN.png) | ![群聊中跟随 Bot 和仅此群的开关](docs/images/rules-zh-CN.png) | ![Discord 频道的命令、聊天记录和广告审核](docs/images/discord-zh-CN.png) |

## 接入第一个机器人

1. **[部署 Worker](docs/zh-CN/deploy.md)**。准备 Node.js 26、pnpm 和 D1，保留[配置模板](wrangler.toml.template)中的两个 Durable Object 绑定。设置 Worker 密钥 `ENCRYPTION_KEY` 和 `ADMIN_SECRET`，可选接入 Cloudflare Access。
2. **打开「我的 Bot」**，添加平台 Token。Telegram 在「连接状态」中点击「初始化机器人」。Discord 需要添加频道、启用斜杠命令并同步服务器命令。[查看平台接入步骤](docs/zh-CN/bots.md)
3. **发送 `/ping`**，收到 `pong` 即可确认命令链路正常。需要 AI 审核或答疑时再配置模型。聊天记录单独开启，开启前请告知群成员。

> 已经在运行旧版？请先阅读[升级迁移指南](docs/zh-CN/upgrade.md)。读取已加密的数据库需要原来的加密密钥。

## 使用指南

| 想做的事 | 对应文档 |
| --- | --- |
| 配置域名、Access、PWA 图标或自动部署 | [部署指南](docs/zh-CN/deploy.md) |
| 设置平台权限、入群验证或 Discord Gateway | [Telegram 和 Discord 接入](docs/zh-CN/bots.md) |
| 用命令调用 HTTPS 接口 | [Webhook 命令与 JSON 示例](docs/zh-CN/commands.md) |
| 让不同群聊使用不同资料 | [AI 答疑与知识库](docs/zh-CN/knowledge.md) |
| 审核消息、接收通知、设置数据保留期限 | [审核与隐私](docs/zh-CN/moderation.md) |
| 迁移配置、更换域名、检查切换结果 | [升级迁移](docs/zh-CN/upgrade.md) |
| 在本地运行、调用管理接口、查看审计记录 | [开发与运维](docs/zh-CN/development.md) |

<details>
<summary>展开查看消息审核、命令编辑和知识库配置截图</summary>

### 处理一条待审核消息

![深色模式下查看发言人、来源和审核操作](docs/images/review-zh-CN.png)

### 编辑 Webhook 命令

![设置 GET 请求地址和响应内容的 JSON 路径](docs/images/commands-zh-CN.png)

### 限制知识库的可用群组

![部署指南仅供两个指定群组使用](docs/images/libraries-zh-CN.png)

</details>
