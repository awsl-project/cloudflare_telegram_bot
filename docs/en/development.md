[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/development.md)

# Development and operations

## Run locally

Use Node.js 26 and the pnpm version in [package.json](../../package.json). For a new checkout copy [the template](../../wrangler.toml.template) to `wrangler.toml` once. Set separate local values for `ENCRYPTION_KEY` (64 hex characters) and `ADMIN_SECRET` in the ignored `.dev.vars`. Omit Access variables for local key login. Use test bots because some actions call real platform APIs.

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open `http://localhost:8787`. For frontend hot reload, run `pnpm run dev:ui` in another terminal. Vite proxies `/api` to the local Worker. Before publishing, run `pnpm run check`, `pnpm test` and `pnpm run build`. The build emits `dist/` and runs a Wrangler dry run. [Deployment instructions](deploy.md)

## Request flow

```mermaid
flowchart LR
    TG[Telegram] -->|Webhook| W[Worker]
    DC[Discord] -->|HTTP Interactions| W
    W -->|REST| DC
    W --> C[Commands]
    C --> H[HTTPS]
    W --> G[GroupAgent]
    G --> M[AI]
    G --> K[GitHub]
    G --> D[(D1)]
    W --> D
    UI[Console] -->|/api| W
    W --> P[Web Push]
    Cron --> W
```

- [frontend/src](../../frontend/src) contains the React and TypeScript console, Tailwind styles, shadcn/ui components and push service worker. [Static rewrites](../../frontend/public/_redirects) allow direct visits to paths such as `/bots`.
- [shared](../../shared) defines types, limits and feature order. [Commands](../../src/commands) keep their own D1 catalogs separate from AI tools.
- [Telegram](../../src/telegram.ts) checks a stable token-derived path and a separate secret header. The path is the first 32 hex characters of HMAC-SHA256 using the token and `webhook-path`. The header uses the full digest with `telegram-webhook`. Token rotation triggers registration on the next scheduled check if a host is saved. Keep callback URLs and headers out of logs.
- [Discord](../../src/discord) verifies Ed25519 signatures, application and channel before deferring commands and posting results through `@discordjs/rest`. Scheduled history sync stores per-channel cursors in settings row 9. The authenticated `POST /api/discord/manage?bot=<key>` endpoint accepts `id` (server ID:channel ID), `action` (`delete`, `kick` or `ban`) and `target` (message or member ID as a string) only for channels with manual actions enabled.
- [GroupAgent](../../src/agent) queues Telegram jobs by bot, chat and topic. Its seven read-only tools cover history, message context, reply chains, document search and reading, issue search and reading. Document search returns up to five results.
- [Database setup and cleanup](../../src/database.ts), [moderation](../../src/moderation) and the [admin API](../../src/admin) share D1. The [scheduled handler](../../src/index.ts) handles cleanup, Telegram webhook maintenance, Discord history sync, group titles and documentation refresh.

## API quick reference

Every path below starts at `/api`. Send JSON for writes. In admin-key mode use the `x-admin-auth` header, or POST the key in that header to `/api/login` and use the signed cookie with `x-admin-ui: 1`. In [Access mode](deploy.md), the Access user JWT and UI header are required. Avoid putting credentials in command history.

| Request | Use |
| --- | --- |
| `GET /api/summary` | Read readiness, services, bots, groups, settings and current versions |
| `POST /api/settings` | Patch shared settings. Omitted fields stay unchanged. Send a complete list when editing libraries |
| `PUT /api/bots/<id>` | Update one profile using its current version. Send rules, library IDs or a name in separate requests |
| `POST /api/init?bot=<id>` | Register one Telegram bot against the current hostname |
| `GET /api/status?bot=<id>&verification=1` | Read webhook state, menu and verification permission counts |
| `POST /api/groups/sync`, `POST /api/wiki/sync` | Refresh titles or cached documentation immediately |
| `GET /api/list/messages?author=bot` | Inspect stored bot replies. Quoted text is available while retained |
| `GET /api/list/reviews?state=pending`, `GET /api/list/verification` | List reviews or join checks. Use `q`, `bot`, `group` and `offset` for filtering and paging |

Example body for `PUT /api/bots/10000`. Read the version first. Without `group`, rules patch the defaults. With `group`, they replace that group’s **entire override set**. Send an empty rules object to restore inheritance. On 409, read the new version and reconcile edits.

```json
{
  "version": "replace-with-current-version",
  "group": "-10012000004",
  "rules": { "switches": { "verify": true, "auto": false } }
}
```

## Diagnose a decision

- `POST /api/messages/classify` requires moderation. Send `scope`, `mid`, and `rev` from the message list with `enqueue: true`. The service reclassifies retained Telegram messages from the last 48 hours, queues suspected ads and scams for review, and notifies administrators. It queues each revision at most once.
- `GET /api/audit` returns the latest 100 events. Filter with `group`, `scope`, `sender` (platform ID), `member` (name or username), `mid`, `event`, `since` (inclusive) and `until` (exclusive). The time range uses event time in Unix seconds. Pass the last ID as `before`. Compare membership actors, verification challenges, message and AI decisions, reviews, bans, member checks, deletions and retries. A batch acknowledgement cannot prove each message existed. `occurred` and `recorded` are Unix seconds. Audit is best effort, without backfill. See [retention](moderation.md).

Related project · [cfworker-middleware-telegraf](https://github.com/Tsuk1ko/cfworker-middleware-telegraf).
