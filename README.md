<div align="center">
  <img src="frontend/public/icon-192.png" width="76" alt="">
  <h1>Cloudflare Bot Console</h1>
  <p><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>
  <p>Manage Telegram bots and a Discord application from one console on Cloudflare Workers.</p>
  <p><a href="docs/en/deploy.md">Deploy</a> · <a href="docs/en/bots.md">Connect a bot</a> · <a href="docs/en/upgrade.md">Upgrade</a> · <a href="https://github.com/awsl-project/cloudflare-bot-console/releases/latest">Latest release</a></p>
</div>

![Overview showing 24 hours of message activity and the latest Telegram and Discord reviews](docs/images/overview-en.png)

## What you can manage

| Task | Telegram | Discord |
| --- | --- | --- |
| Run commands | `/start`, `/ping` and custom webhooks, even with group features off | `/ping` and custom slash commands in enabled channels |
| Set rules | Defaults per bot, overrides per group | Switches per server and channel |
| Review suspected spam | Ignore, mark a false positive, delete or ban after confirmation | Ignore, mark a false positive or delete a single message |
| Answer questions | Mentions and automatic replies using group history, GitHub docs and issues | Custom commands |
| Welcome and verify members | Welcome messages and supergroup verification | — |

Use the console in English or Simplified Chinese. Install it on your phone for review notifications. The screenshots use fictional accounts and messages.

| Telegram bot | Group overrides | Discord channel |
| :---: | :---: | :---: |
| ![Telegram bot settings](docs/images/bot-en.png) | ![Rules inherited from a bot or overridden in one group](docs/images/rules-en.png) | ![Discord channel with three independent features](docs/images/discord-en.png) |

## First connection

1. **[Deploy the Worker](docs/en/deploy.md)** with Node.js 26, pnpm, D1 and the two Durable Object bindings in [the template](wrangler.toml.template). Set `ENCRYPTION_KEY` and `ADMIN_SECRET` as Worker secrets. Cloudflare Access is optional.
2. **Open My bots** and add a token. For Telegram, choose **Connection → Initialize bot**. For Discord, add a channel, enable slash commands and sync its server menu. [Platform setup](docs/en/bots.md)
3. **Send `/ping`** and look for `pong`. Add an AI service only when you want model-based reviews or answers. Enable history separately and tell members what you collect.

> Already running an earlier version? [Read the upgrade guide](docs/en/upgrade.md) before changing bindings or keys. An existing encrypted database needs its original encryption key.

## Guides

| I want to… | Start here |
| --- | --- |
| Set up a domain, Access, PWA icons or CI | [Deployment](docs/en/deploy.md) |
| Configure permissions, verification or Discord Gateway | [Telegram and Discord](docs/en/bots.md) |
| Connect a command to an HTTPS endpoint | [Webhook commands and JSON examples](docs/en/commands.md) |
| Give two groups different reference material | [AI replies and knowledge bases](docs/en/knowledge.md) |
| Review a message, receive alerts or set retention | [Moderation and privacy](docs/en/moderation.md) |
| Migrate settings, change domains or troubleshoot a cutover | [Upgrades](docs/en/upgrade.md) |
| Run locally, call the API or inspect audit events | [Development and operations](docs/en/development.md) |

<details>
<summary>See the review queue, command editor and knowledge base settings</summary>

### Review a flagged message

![Expanded review with the sender, source and moderation actions in dark mode](docs/images/review-en.png)

### Edit a webhook command

![Command editor with a GET endpoint and a JSON response path](docs/images/commands-en.png)

### Limit a knowledge base to selected groups

![Deployment guide available to two selected groups](docs/images/libraries-en.png)

</details>
