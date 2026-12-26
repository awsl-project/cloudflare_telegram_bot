<div align="center">
  <img src="frontend/public/icon-192.png" width="64" alt="">
  <h1>Cloudflare Bot Console</h1>
  <p><a href="README.md">English</a> · <strong>简体中文</strong></p>
  <p>部署一次，管理多个 Telegram 和 Discord Bot。按群组或服务器分配知识库，按话题或频道隔离对话。</p>
  <p><a href="docs/zh-CN/deploy.md">部署</a> · <a href="docs/zh-CN/bots.md">接入 Bot</a> · <a href="docs/zh-CN/architecture.md">架构</a> · <a href="docs/zh-CN/upgrade.md">升级</a></p>
</div>

```mermaid
flowchart LR
    KB("共享知识库<br/>GitHub 文档与 Issue") --- W("Bot Console<br/>一个 Worker")
    W --- T("Telegram Bots") & D("Discord Bots")
    T --- G1("用户群") & G2("开发群")
    D --- S1("社区服务器") & S2("测试服务器")
    classDef default fill:#f6f8fa,color:#24292f,stroke:#c9d1d9
    classDef core fill:#0969da,color:#fff,stroke:#0969da
    classDef source fill:#e5f6ed,color:#11623b,stroke:#6fc39a
    classDef telegram fill:#e4f4ff,color:#055a91,stroke:#63b3ed
    classDef discord fill:#eeedff,color:#4036aa,stroke:#9993fd
    class T telegram
    class D discord
    class W core
    class KB source
```

## 快速开始

1. 用 Node.js 26 和 pnpm 安装依赖，按[部署指南](docs/zh-CN/deploy.md)绑定 D1 和 `AGENT`，运行 `pnpm run deploy`。设置 `ENCRYPTION_KEY` 和 `ADMIN_SECRET`，登录控制台并初始化。
2. 在「我的 Bot」[添加机器人](docs/zh-CN/bots.md)。Telegram 点击「初始化机器人」。Discord 填写交互回调地址，启用测试频道的斜杠命令并同步菜单。一次同步会[替换已配置服务器和 Bot 私聊的菜单](docs/zh-CN/commands.md)。
3. 在 Bot 私聊或已启用的 Discord 频道发送 `/ping`，收到 `pong` 即可。此时无需配置 AI。

需要答疑时，在「系统设置」配置模型，再到「共享知识库」[分配资料](docs/zh-CN/knowledge.md)。Telegram 可开启 @ 答疑和[消息审核](docs/zh-CN/moderation.md)，Discord 在频道内使用 `/ask`。

![新版控制台的消息趋势与待审核列表，使用演示数据](docs/images/overview-zh-CN.png)

[自定义命令](docs/zh-CN/commands.md) · [开发与运维](docs/zh-CN/development.md) · [最新版本](https://github.com/awsl-project/cloudflare-bot-console/releases/latest)
