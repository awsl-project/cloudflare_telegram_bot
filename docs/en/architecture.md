[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/architecture.md)

# How one Worker serves multiple communities

One Worker serves the console, the admin API and both platforms’ callbacks. Each bot can serve multiple groups or servers. Add a bot, connect a group or change library access in the console without redeploying.

## Request flow

```mermaid
flowchart TD
    TG("Telegram bots") -->|Webhook| W("Cloudflare Worker")
    DC("Discord bots") -->|HTTP Interactions| W
    UI("Admin console") -->|/api| W
    CR("Every 15 minutes") -->|Cron| W
    W -->|Commands| C("Built-ins and HTTPS endpoints")
    W -->|Review and Q&A| A("GroupAgent<br/>Durable Objects")
    W --> D[("D1")]
    A --> D
    A --> M("AI service")
    A -->|Read only| K("GitHub issues")
    W -->|Sync docs| R("GitHub repositories")
    classDef default fill:#f6f8fa,color:#24292f,stroke:#c9d1d9
    classDef core fill:#0969da,color:#fff,stroke:#0969da
    classDef data fill:#e5f6ed,color:#11623b,stroke:#6fc39a
    class D,A data
    class W core
```

- **Telegram** sends updates to a [webhook](../../src/telegram.ts) for each bot. The Worker checks the path and a separate secret header, then routes messages by chat and topic. Commands run directly. Group rules determine which messages go to the agent for review, mention replies or automatic answers. Suspected spam enters the review queue and can trigger Web Push notifications.
- **Discord** apps share the [interaction endpoint](../../src/discord/interactions.ts) at `/webhook/discord`. The Worker selects a public key by application ID, verifies the Ed25519 signature, checks the server and channel or the bot DM context, acknowledges the interaction and posts the result via REST. Only server channels can use AI via `/ask`. Servers and bot DMs share one global command list with per-command contexts. Ordinary messages and mentions trigger neither replies nor content review.
- **The console** connects the [React frontend](../../frontend/src) to the [admin API](../../src/admin) using an admin secret or Cloudflare Access. Each bot has its own [commands](../../src/commands). The model cannot invoke custom webhooks or perform admin actions.

## What communities share

| Scope | Telegram | Discord |
| --- | --- | --- |
| Rules and prompts | Bot defaults with per-group overrides | Channel switches and a prompt per application and server. An empty prompt gives the assistant a neutral identity |
| Knowledge bases | Both the bot and the group need access | Assigned per application and server, shared by enabled channels |
| Conversations | Separate by bot, group and topic | Separate by application, server and channel. Members in one channel share a conversation |
| Chat history | Saved on arrival when enabled | Fetched periodically for opted-in channels, independently of live Q&A |

For example, assign the same deployment guide to a support group and a community server. Members of both can search it. The server’s `#install` and `#feedback` channels keep separate conversations. A test server without access cannot search the guide. If its prompt is blank, it also keeps a neutral identity.

[Library access](knowledge.md) determines what the assistant can look up. The [server prompt](../../src/discord/prompts.ts) controls how it introduces itself. Changing the prompt, history mode or accessible sources selects a separate Discord [conversation context](../../src/agent/session.ts). Retained D1 messages remain available until they expire.

Read-only tools can retrieve message history, context and reply chains, and search or read authorized documents and issues. Each [document search](../../src/agent/wiki.ts) returns up to five results.

## Storage and scheduled work

- **D1** stores encrypted runtime configuration, bot profiles, commands, library definitions, cached documents, messages, reviews and audit events. In `settings`, row 9 tracks Discord channel cursors and row 10 holds versioned server prompts. See [database setup and cleanup](../../src/database.ts) and [retention](moderation.md).
- **[GroupAgent](../../src/agent/index.ts)** uses the `AGENT` binding for Telegram topic jobs and Discord follow-up questions. Each Durable Object keeps its own conversation state. Neither platform needs a persistent WebSocket.
- **[One scheduled handler](../../src/index.ts)** runs every 15 minutes. It handles cleanup, bot identities, Telegram webhook maintenance, group names, members, Discord history and document refreshes. Discord sync is incremental per channel. Messages deleted before sync may be missed. Documents refresh on a per-source schedule. Issue searches run on demand.

[Deployment and bindings](deploy.md) · [Platform permissions](bots.md) · [Menu sync](commands.md) · [Development and API](development.md)
