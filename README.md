<div align="center">
  <img src="frontend/public/icon-192.png" width="64" alt="">
  <h1>Cloudflare Bot Console</h1>
  <p><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>
  <p>Run multiple Telegram and Discord bots on one Cloudflare Worker. Share knowledge bases across communities while keeping conversations separate.</p>
  <p><a href="docs/en/deploy.md">Deploy</a> · <a href="docs/en/bots.md">Connect a bot</a> · <a href="docs/en/architecture.md">Architecture</a> · <a href="docs/en/upgrade.md">Upgrade</a></p>
</div>

```mermaid
flowchart LR
    KB("Knowledge bases<br/>GitHub docs and issues") --- W("Bot Console<br/>One Worker")
    W --- T("Telegram bots") & D("Discord bots")
    T --- G1("Support group") & G2("Developer group")
    D --- S1("Community server") & S2("Test server")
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

## Quick start

1. **[Deploy](docs/en/deploy.md)** with Node.js 26 and pnpm. Install dependencies, bind D1 and `AGENT` using the [template](wrangler.toml.template), then run `pnpm run deploy`. Set `ENCRYPTION_KEY` and `ADMIN_SECRET`, sign in and initialize the console.
2. **[Connect a bot](docs/en/bots.md)** under **My bots**. For Telegram, select **Initialize bot**. For Discord, set the Interactions Endpoint URL, enable slash commands in a test channel and sync the menu. One sync [publishes global commands and removes duplicate server menus](docs/en/commands.md).
3. **Test** with `/ping` in a bot DM or the enabled Discord channel. Expect `pong`. No AI service is needed for this check.

For AI answers, configure a model in **Settings** and [assign knowledge bases](docs/en/knowledge.md) to groups or servers. Telegram supports mentions and [message review](docs/en/moderation.md). Discord members can use `/ask` in enabled channels.

![Console overview showing message activity and recent reviews with demo data](docs/images/overview-en.png)

[Custom commands](docs/en/commands.md) · [Development and operations](docs/en/development.md) · [Latest release](https://github.com/awsl-project/cloudflare-bot-console/releases/latest)
