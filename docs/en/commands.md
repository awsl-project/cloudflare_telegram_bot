[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/commands.md)

# Webhook commands

Choose **My bots → a bot → Commands**. Each enabled command calls an HTTPS endpoint when a member explicitly invokes it. The AI assistant cannot call these endpoints. Each catalog supports up to 99 custom names matching `[a-z0-9_]{1,32}`. Enter the name without the leading slash. `start` and `ping` are reserved.

![Edit the release command](../images/commands-en.png)

## GET example

Replace the example domains with endpoints you control. Each example is one entry in the `commands` array. If the service returns `{"result":"v0.1.0"}`, sending `/release` replies with `v0.1.0`.

```json
{
  "command": "release",
  "description": "Latest release",
  "enabled": true,
  "method": "GET",
  "url": "https://api.example.org/release",
  "passArgs": false,
  "path": "$.result",
  "reply": "text"
}
```

## POST example

Sending `/docs webhooks` produces the JSON request `{"query":"webhooks","source":"docs"}`. The bot returns the title of the first result.

```json
{
  "command": "docs",
  "description": "Find a guide",
  "enabled": true,
  "url": "https://api.example.org/search",
  "method": "POST",
  "passArgs": true,
  "headers": { "Accept": "application/json" },
  "body": { "query": "{{args}}", "source": "{{command}}" },
  "path": "$.items[0].title",
  "reply": "text"
}
```

| Field | Behavior |
| --- | --- |
| `passArgs` | Off by default. When enabled, GET includes nonempty arguments as `args`. POST defaults to `{"command":"docs","args":"webhooks"}` without a template. |
| `body`, `headers` | POST replaces placeholders inside nested strings before encoding JSON. Disabled forwarding gives an empty `{{args}}`. Only non-sensitive ASCII header values are accepted. |
| `path` | Empty for plain text. JSON paths support `$`, dotted keys, quoted bracket keys and numeric indices. The result must be a string, number or boolean. |
| `reply` | `text` returns text. For `photo`, return a public HTTPS image URL. Telegram sends the photo, Discord posts the URL as text. |

Any member who can run a command can trigger the request. Use a trusted public service designed for this traffic. Keep secrets out of URLs, headers and bodies. Administrators can read the entire catalog. The Worker masks common sensitive patterns in arguments and sends no automatic sender or group metadata. Requests time out after 10 seconds, reject redirects and accept up to 256 KiB of response data.

## Saving and syncing

Telegram saves the catalog in D1 and updates the menu immediately. `/start` lists enabled commands. Removing all custom commands leaves only `/start` on the menu. `/ping` still works. For Discord, [sync once per bot](bots.md) after saving. The bot DM menu works even without a configured server channel.

Confirming a manual sync adds `&reset=1`. Discord replaces and verifies each configured server menu first. If a server fails, the global menu stays unchanged. The Worker then replaces all global commands with `/ping` and enabled custom commands except `/ask`, scoped to [bot DMs](https://docs.discord.com/developers/interactions/application-commands#interaction-contexts) (`contexts: [1]`). It reads back the names, types and DM scope before reporting success. This removes old global commands from servers. An API sync without `reset=1` updates enabled servers only.

Telegram updates the default menu and removes general, Chinese and English overrides for private chats, groups, administrators and groups configured for this bot. Other languages, individual members and unconfigured chats retain their specific overrides. A failure may leave some scopes updated. Check permissions and retry. Ordinary saves, initialization and requests without this parameter skip the additional cleanup.

For automation, read `GET /api/commands?bot=<id>` and PUT the current `version` and **complete** `commands` array to the same URL. Use a numeric Telegram bot ID or a key from `services.discordBots[].key` in `GET /api/summary`. Discord bot keys have the form `discord:<application ID>`. A 409 means the catalog changed. Reload before editing. If Telegram returns `synced: false`, the save succeeded. Retry with **Sync menu** or `POST /api/commands/sync?bot=<id>`. For Discord, use `POST /api/discord/sync?bot=<id>`. See [API authentication](development.md).
