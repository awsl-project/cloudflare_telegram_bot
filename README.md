# Cloudflare Telegram Bot

Cloudflare Workers, Telegraf and a React admin console for Telegram groups.
The support assistant searches the configured project documentation and public GitHub issues.

## Setup and upgrades

Use Node.js 26 and the pnpm version in `package.json`. Set `CLOUDFLARE_API_TOKEN`
in the shell for Wrangler if you use token authentication.

```bash
pnpm install --frozen-lockfile
cp wrangler.toml.template wrangler.toml  # new installations only
# Edit wrangler.toml for your Worker, routes, bot name and model endpoint.
pnpm run check
pnpm test
pnpm run build
pnpm run deploy
pnpm exec wrangler secret put TELEGRAM_BOT_TOKENS
pnpm exec wrangler secret put ADMIN_SECRET
```

Use comma-separated bot tokens and a unique, high-entropy admin secret.
Set these secrets once. Rotate old or shared admin credentials before enabling
message access. The console uses a signed HttpOnly cookie valid for 12 hours.
API clients can still use `x-admin-auth`.

On upgrades, merge the template's compatibility flags, static assets, D1,
Durable Object binding, SQLite migration and cron trigger into the existing
TOML. Preserve the existing database and routes. Wrangler provisions the
`DB` binding and the `AGENT` namespace at deploy time. Sync the GitHub
`WRANGLER_TOML` secret before pushing to main.

After upgrading an existing installation, run authenticated `POST /admin/setup`
once to create the audit table and add missing columns. This does not reinitialize the webhook.

Open the production Worker URL over HTTPS. Log in, click **准备数据库** if
prompted, then go to **我的 Bot → 选择机器人 → 连接状态 → 初始化机器人**. This step creates missing
tables, updates authenticated webhooks to receive edits and membership changes,
and removes the old `/chatgpt` command from Telegram's menu. Run it manually
after upgrading. CI never registers webhooks. Enable new group features only
after the database is ready.

## Group names and Discord

Use **我的 Bot → 群组** to name a Telegram group or Discord channel. Click the name,
edit it, then save. An empty name restores the default. Names are stored in D1
(`settings`, row 3) and shared by the console. Renaming never calls Telegram
or Discord. The inbox filter supports individual groups and channels.

Discord is optional. Existing Telegram scopes and allowlists stay unchanged.
Use one dedicated Discord application for this Worker. Install its bot with
the `bot` and `applications.commands` scopes in each target server. Grant
View Channel, Send Messages and Read Message History. Grant Manage Messages
only where admins should be able to delete messages.

1. Put the Discord bot token in the Worker secret `DISCORD_BOT_TOKEN`.
   Use `pnpm exec wrangler secret put DISCORD_BOT_TOKEN`. Keep the token out of TOML.
2. Copy and uncomment the `DISCORD_GATEWAY` binding and the **v2** migration from
   `wrangler.toml.template` into both the deployment config and CI's
   `WRANGLER_TOML`, preserving the existing v1 migration. Under `[vars]` set
   `DISCORD_APPLICATION_ID` and the channel lists you need. Each list uses
   comma-separated `server_id:channel_id` pairs, all as strings.

   ```toml
   DISCORD_APPLICATION_ID = "123456789012345678"
   DISCORD_CHANNELS = "111111111111111111:222222222222222222"
   DISCORD_MODERATION_CHANNELS = "111111111111111111:222222222222222222"
   DISCORD_CONTEXT_CHANNELS = "111111111111111111:333333333333333333"
   ```

   The three lists independently enable commands, AI moderation and chat
   history. Moderation sends masked text to the configured model. Without
   history, a flagged message still keeps its review text for up to 24 hours.
   Private messages, other channels, bot authors and incoming webhooks are excluded.
   Enable **Message Content Intent** for history or moderation.
3. Deploy, prepare D1 and press **群组管理 → Discord → 检查连接** to start
   the Gateway. Check again to see its state. The scheduled Worker also
   starts it after D1 setup. The outbound WebSocket keeps a Durable Object
   active and incurs runtime charges. Events missed during a cold restart
   are not backfilled. Review live text messages from connection time onward.
4. In **我的 Bot → Discord → 管理 Discord 命令** choose **同步 Discord** after each catalog change.
   This replaces **all guild commands for this application** in each listed
   command server with `/ping` and the enabled commands. Global commands
   are unchanged. Commands with arguments accept the optional `args` string.
   A photo response is sent as a link. Servers removed from the allowlist
   can retain stale menu entries, but this bot will reject their execution.
5. By default slash commands arrive through the Gateway. For HTTP
   interactions instead, set `DISCORD_PUBLIC_KEY` to the application's
   hex public key, then register `https://your-host/webhook/discord` as the
   Discord **Interactions Endpoint URL**. This endpoint verifies Discord's
   signature and timestamp. With only HTTP commands, no live Gateway is
   needed. Moderation and chat history always require the Gateway.

Discord ad and scam reviews share the existing threshold, push notifications
and admin queue. Admins can ignore, mark a false positive or confirm deletion
of one message. The bot checks the live author and revision before deleting.
Bulk deletion, bans, automatic replies and membership verification remain
Telegram features.

## Optional Cloudflare Access

Create a [self-hosted Access application](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)
for the entire console hostname. Allow only administrator emails. Under **Destinations → Manage public paths**,
make `/webhook/*` public for platform callbacks. Telegram uses
`/webhook/telegram/{key}`. Each token derives its own stable path from the first
32 hexadecimal characters of HMAC-SHA256 with the label `webhook-path`.
The independent `telegram-webhook` label derives the full secret header.
A token change triggers re-registration on the next scheduled run. Token order
does not affect the URLs. Avoid logging webhook URLs and request headers. Discord uses
`/webhook/discord` with application ID and signature checks. It returns 404
when Discord is disabled. Unregistered paths return 404. During upgrades, keep
the previous Telegram route public until the new address is verified.

For PWA installation behind Access, make these exact static paths public on
each console domain: `/manifest.webmanifest`, `/icon.svg`, `/icon-192.png`,
`/icon-512.png` and `/apple-touch-icon.png`. Keep the app, service worker and
admin endpoints protected.

When changing domains, protect both hosts with the same Access application and
make the Telegram path public on both. Add the new custom domain to the Worker
and set `TELEGRAM_WEBHOOK_HOST` to its hostname. The next scheduled run
registers the webhook and commands, then checks the registered URLs and menus
before recording the migration in D1. Manual initialization also uses this
host even if the console is open on the old domain. Web Push subscriptions
need to be enabled again on the new origin.

Set both variables in `[vars]` and sync `WRANGLER_TOML` if deploying via GitHub Actions.

```toml
CF_ACCESS_TEAM_DOMAIN = "https://your-team.cloudflareaccess.com"
CF_ACCESS_AUD = "your-application-aud-tag"
```

Access mode requires a verified user JWT from that application and `x-admin-ui: 1` on every
`/admin/*` request. The console sends this header automatically. Every allowed user has full admin rights.
Signing out ends the [Access session across applications](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/).
Keep `ADMIN_SECRET` for sender aliases. Access mode ignores `x-admin-auth` and existing console cookies.
An incomplete configuration blocks admin access. Omit both variables to use the original login.

## Webhook commands

Open **我的 Bot → 选择机器人 → 命令** to edit the selected bot’s slash commands. Only explicit slash commands trigger these
requests. Pi has no access to them. `/start` displays the enabled commands
and `/ping` remains a built-in health check.

Manual initialization registers the selected webhook, reads its D1 catalog
and sets that bot’s menu to `/start` followed by the enabled commands.
The same list drives `/start`, explicit menu sync and command execution.
An empty saved catalog leaves only `/start` on the menu. Saving commands
synchronizes the menu directly without reinitializing the webhook.

New installations start with an empty command list. Existing D1 commands persist across deploys.

Use the same admin authentication as the console. `GET /admin/commands?bot=<bot_id>` returns
a version and a list. Edit the list and send the **entire** object back with
`PUT /admin/commands?bot=<bot_id>`. A stale version returns 409. Saving also updates the
Telegram menu. If the result has `synced: false`, the configuration was saved.
Retry with `POST /admin/commands/sync?bot=<bot_id>` or **同步菜单**.

A single entry in the `commands` array can look like this.

```json
{
  "command": "weather",
  "description": "查询天气",
  "enabled": true,
  "url": "https://example.com/weather",
  "method": "GET",
  "passArgs": true,
  "path": "$.data[0].summary",
  "reply": "text"
}
```

Use a trusted public HTTPS endpoint designed for public use. Any member can
invoke the command. URLs are visible to administrators. Keep credentials out
of them. Requests do not follow redirects and have a 10-second timeout and
a 256 KiB response limit. GET appends `args` when nonempty and enabled.
POST sends JSON with `command` and `args`. Leave `passArgs` off to keep user
text out of requests. No group or sender metadata is sent.

Optional `headers` is an object of non-sensitive ASCII header values. POST
also accepts a `body` object such as `{"query":"{{args}}","name":"{{command}}"}`.
The Worker substitutes strings before JSON encoding, including nested values.
With argument forwarding off, `{{args}}` expands to an empty string. Keep secrets
out of every field because administrators can read the entire catalog.

Leave `path` empty for plain text. The supported JSONPath subset reads one
scalar using `$`, dotted keys, quoted bracket keys or array indices. Filters,
wildcards and executable expressions are unsupported. Use `reply: "photo"`
for an HTTPS image URL or `"text"` for a text reply.

## Group assistant and moderation

Each capability has its own Worker secret. Enter numeric chat IDs separated by
commas, e.g. `-1001111111111,-1002222222222`. Unset lists are empty.
To enable all four capabilities in one group, enter that ID in **each** list.
Welcome and verification lists are independent.

| Worker secret | Behavior |
| --- | --- |
| `CONTEXT_CHAT_IDS` | Save group text and captions, share history between participants within the same topic |
| `AI_CHAT_IDS` | Answer explicit @mentions of this bot |
| `AUTO_REPLY_CHAT_IDS` | Answer likely project support questions without a mention |
| `MODERATION_CHAT_IDS` | Review likely ads and scams even without a mention |

```bash
pnpm exec wrangler secret put OPENAI_API_KEY
pnpm exec wrangler secret put CONTEXT_CHAT_IDS
pnpm exec wrangler secret put AI_CHAT_IDS
pnpm exec wrangler secret put AUTO_REPLY_CHAT_IDS
pnpm exec wrangler secret put MODERATION_CHAT_IDS
```

Set `OPENAI_API_URL` to a trusted API base without the `/v1` suffix.
Use an OpenAI-compatible chat model with JSON output, streaming and tool calls.
`OPENAI_MODEL` defaults to `gpt-4o-mini`. An optional read-only Worker
`GITHUB_TOKEN` can increase the public GitHub API rate limit.

### Runtime settings

Use **系统设置** or authenticated `GET /admin/settings` and `POST /admin/settings`.
POST accepts a partial JSON object. Omitted fields keep their existing values.
Console settings cover retention, the shared library list and notification text.
Credentials remain in Worker secrets.

**我的 Bot** lists the configured Telegram identities. Choose a bot for its
groups, slash commands, default rules, library grants and connection status.
Each device can mute individual bots. Review, message and verification views
support a bot filter. Group nicknames stay shared.

The first bot access or scheduled run creates `bot_profiles` and migrates D1
in a batch. The marker is settings row 8. It imports the six Telegram lists,
existing rules, libraries and command catalog for each current Telegram ID.
A feature enabled in every configured group becomes a bot default. Other
enabled groups receive an override. The old shared catalog stays available
to Discord. Reordering tokens and rotating a token for the same ID preserve
the profile. A new ID added after migration starts with its group functions
disabled, an empty command catalog and no library grants.

After migration the union of the six chat ID lists is the allowlist. Configure
individual features in **默认规则** and **群组**. A group only overrides fields
you change. Restore inheritance by clearing its overrides. An unlisted chat
cannot activate group features. The list represents allowed chats, not proof
of Telegram membership. Use `GET /admin/summary` for profiles and
`PUT /admin/bots/<bot_id>` with the current `version` and either `rules` or
`libraries` (library IDs). Omitting `group` patches bot defaults. Including
a group ID replaces the complete override set for that group. An empty
group rules object restores inheritance. Stale profiles return 409.
Use `POST /admin/init?bot=<bot_id>` to initialize a single bot.

- **知识库** manages a list of `libraries`. Each has a unique `name`, a public
  GitHub `repo` (owner/repository), `branch`, `docs` directory, public HTTPS
  `wiki` URL and `groups`. Use `"all"` for a global library or an array of one
  or more group keys such as `["telegram:-100123", "telegram:-100456"]`.
  Existing single-repository settings appear as one global library. Empty
  Wiki URLs enable Issue lookup only. Telegram retrieval requires a library grant for the bot and a matching group scope.
  Authorize new libraries under **我的 Bot → 知识库**. Preserve library IDs when editing. Issue access covers the entire repository.
  On one branch, use separate directories to keep document sets distinct.
  Changing the effective library list separates the AI session from old tool
  results. It does not retract replies already posted to the group.
- **同步文档** or `POST /admin/wiki/sync` updates the D1 cache from the recursive
  Git tree. One cron trigger runs every 15 minutes for maintenance. It checks
  the last successful update in D1 for each document source and Telegram group.
  Each is refreshed every three days. New or incomplete sources are due on the
  next tick. Manual **同步文档** and **更新群名** bypass that interval and reset
  the clock after success. Each pass divides a budget of 16
  downloads between sources with at least one per source. Markdown files must be
  at most 512,000 bytes each. Check `failed` for unavailable sources. Repeat until
  `remaining` is zero for an immediate initial import.
- **AI 与审核** controls `instructions`, `classification`, `cooldown` in seconds,
  and the integer percentages `adThreshold` (80) and `replyThreshold` (90).
- **消息文案** controls verification and notification text. Include exactly one
  `{user}` in each of `welcome`, `verify` and `verified` to preserve Telegram mentions.

The bot must receive ordinary group messages. Make it a group administrator
or disable privacy mode via BotFather and re-add it. Grant delete permission
for approved removals. Only incoming group text and captions are processed.
There is no Telegram history import, image analysis or private chat memory.

With moderation enabled, the model classifies every new or edited member
message with text or a caption, including commands and @mentions. Automatic
replies also use model classification for new non-command messages, even
without a question mark. When both features are enabled they share one
classification. Model usage grows with message volume.

A suspected ad takes priority over answering. The model cannot delete anything. An administrator
must confirm deletion in **消息审核**. Edits received before approval invalidate
pending reviews. Concurrent decisions claim the same review only once.
Classification can miss ads or flag legitimate messages. If the model fails,
automatic replies and new review alerts can be skipped.

To rerun classification, send an authenticated `POST /admin/messages/classify`
with the JSON fields `scope` and `mid` from `GET /admin/list/messages`. The bot
and group must still have moderation enabled. This uses the retained member
message alone with the current model. It returns
`kind`, `confidence` and `reason` without creating a review, sending a push
notification or contacting Telegram. Optionally pass `preview: true` to preview
a direct mention response for a non-ad in a group with AI and history enabled.
The preview uses the live model, read-only tools and temporary Pi memory. It
does not append to the topic session or send a message.

### Review actions

**处理消息** preselects message removal, bulk removal and a permanent ban when
available. The administrator must confirm. Deselect the ban and bulk actions
to delete only the selected message. Bulk deletion covers this sender's
recorded messages in the same group from the last 48 hours, including ordinary
conversation. The server rechecks the selection before sending batches to
Telegram. Refresh if the set changed or a batch failed.

**封禁用户** permanently bans the sender until an administrator unbans them.
The bot verifies the permanent ban with Telegram and explicitly deletes the
selected message IDs. It also requests history removal via `revoke_messages`.
Removal outside the recorded 48-hour window cannot be independently verified. The bot needs permission to restrict
members. Only active pending reviews in the authenticated console show the
sender's display name and ID alongside the group name and ID. For anonymous
posts the console shows the sending chat. The worker uses Telegram to look up
older pending senders where possible. The 24-hour cleanup clears these identities.
History, audit events and model inputs continue to use sender aliases.
Banning requires a verified user ID.

The scheduled job fetches Telegram titles for configured groups. Custom console
nicknames take precedence. Clearing a nickname restores the Telegram title.
Changing a nickname has no effect on Telegram itself.

The review list shows the model’s classification confidence. For pending
reviews that lack a score, authenticated `POST /admin/reviews/:id/score`
records the new classification and confidence as a separate reassessment.
Scores alone never authorize removal or bans.

Removed messages keep their text in the admin history under the usual retention
limits. The bot excludes them from subsequent D1 context and tool lookups.

### Group permissions

Authenticated `GET /admin/diagnostics?scope=<bot_id>:<chat_id>` checks a
configured verification group's default text permission, slow mode and
member count. Each page checks up to 16 accounts from that group's D1
verification records against Telegram. Pass `next` as `after` until it is
null. This read-only check covers known accounts only.

Each row pairs a group alias and stored verification state with live Telegram
membership. `canSend` covers text permission. It is null for absent accounts
and unavailable permissions. A failed lookup returns `status: "unknown"`.
`until` is a Unix timestamp or zero for an indefinite restriction or ban.

Add `&view=administrators` to list current administrators including bots.
`canBan` reflects current rights. Match `actorAlias` with the actor in
`membership` audit events to investigate a specific ban. Anonymous accounts
are shown by alias only. This endpoint does not retrieve historical events.

### Moderation audit

After database setup, authenticated `GET /admin/audit` returns the latest 100
events. Filter by `scope` (bot ID and chat ID joined by a colon), `sender`
(group alias), `mid` or `event`. Pass the last ID as `before` for the next page.
Use the same scope and alias to follow a member across messages and topics.

- `membership` records Telegram status changes for verification and moderation
  groups, with the actor type and alias. `verification` tracks challenges.
- `message` and `ai` trace intake, topic, classification, response decisions
  and review creation. New reviews include a verification snapshot when
  the sender is a user. A missing record alone cannot establish a bypass.
- `ban` records checks before and after enforcement. A `member_check` is a
  snapshot at query time. `delete` records Telegram's batch acknowledgement,
  which cannot prove each message existed. `retry` records per-message results.
  `review` captures the action requested through the shared admin account.

`occurred` uses the Telegram event time when available. `recorded` is the
database write time. Both use Unix seconds. Audit writes are best effort,
without historical backfill, message bodies or raw member IDs. Cleanup
retains events for up to 30 days or the shorter configured age limit.
Removing history rows also prunes their `message` and `ai` events.

### Context and retention

Inform members before enabling collection. Sender aliases are scoped to a bot
and group. Common credentials and email addresses are masked on a best-effort
basis. Text may still contain sensitive data. The classifier receives only the
current message and must quote evidence from it for spam decisions. Replies can
use same-topic context. Different speakers have stable group aliases. Anonymous
administrators posting as a chat share that chat’s identity. Issue queries go to GitHub.

D1 retains up to 100,000 messages per bot and group for up to 30 days by
default. Adjust either limit in **系统设置**. Zero disables that limit.
Cleanup runs every 15 minutes. Review copies lose their body and reason after
24 hours and metadata expires after 90 days. With history disabled, jobs and
deduplication metadata can still exist temporarily and flagged messages are
still saved for review.

Pi Durable uses one SQLite session per bot, group and topic with context enabled.
It gets up to 20 new recent messages, compacts model context automatically
within a 32k-token budget and can retrieve older D1 history. Without history,
each answer uses memory only. Cleanup resets a topic session when its earliest
context is pruned by the group count or age limit. With both limits disabled
there is no fallback expiry. Edits do not immediately remove content already
in Pi. The default automatic reply cooldown is 60 seconds per topic. Explicit mentions bypass it.

### Web Push

Set `VAPID_SUBJECT` in the Worker configuration to a public contact URL or
`mailto:` address. For GitHub Actions, generate a key pair **once** if the
repository does not already have a `VAPID_KEYS` secret.

```bash
node --input-type=module -e "import {generateVAPIDKeys} from 'web-push'; console.log(JSON.stringify(generateVAPIDKeys()))" | gh secret set VAPID_KEYS
```

The deploy job passes this key pair to Wrangler as a Worker secret. If the
GitHub secret is absent, CI preserves any existing Worker key pair. For direct
deployments, use `pnpm exec wrangler secret put VAPID_KEYS` as the receiving
command instead. Keep the keys stable across releases to preserve subscriptions.

On each device, open **推送通知 → 开启通知** and send a test.
On iPhone, add the site to the Home Screen first. The encrypted notification
contains the review ID and configured notification copy. Failed deliveries do not remove reviews from the
inbox. Expired subscriptions (404 or 410) are removed automatically.

## Frontend development

Run `pnpm run dev` to serve the built console with the local Worker on port
8787. For live frontend updates, start `pnpm run dev:ui` in another terminal.
Vite proxies `/admin` to the local Worker. Use test bot credentials in
`.dev.vars` because initialization and review actions can contact Telegram.

The React and TypeScript entry point is `frontend/src/main.tsx`. The pages in
`frontend/src/pages` use Tailwind CSS and shadcn/ui components in
`frontend/src/components/ui`. Vite bundles the app and emits the push service
worker at `/sw.js`. The console uses hash links so notification links survive
login and page reloads.

Open **群聊记录 → 机器人回复** to see stored bot replies. The quoted text
comes from the same bot and group and is available while the original
message is retained. The filter includes both automatic and @mention replies.

## Architecture

```mermaid
flowchart LR
    TG[Telegram] --> W[Worker webhook]
    W --> V[Welcome and verification]
    W -->|Slash command| Cfg[Enabled D1 commands]
    Cfg -->|GET or POST| Hook[Configured webhook]
    Hook -->|Text or photo| TG
    W --> M[Group message intake]
    V --> D[(D1)]
    M --> D
    M --> G[GroupAgent per bot, group and topic]
    G --> C[Classify group messages]
    C -->|Possible spam| R[Review queue in D1]
    C -->|Relevant question or direct mention| P[Pi Durable]
    G -->|Mention-only mode| P
    P --> T[Seven read-only tools]
    T --> D
    T --> Wiki[Wiki cache in D1]
    Cron --> Sync[GitHub Markdown sync] --> Wiki
    T --> Issues[GitHub Issues]
    P -->|Reply| TG
    R --> Push[Web Push]
    Push --> UI[React and shadcn/ui console]
    UI --> A[Authenticated admin API]
    A --> D
    A --> R
    A -->|Confirmed deletion| TG
    Cron[Scheduled cleanup] --> D
```

- `shared/` defines the admin and command contracts, group feature order and
  validation limits for the Worker and the console.
- `src/commands/` separates D1 storage, Telegram registration, webhook
  requests and admin endpoints. These commands stay outside the AI tool registry.
- `frontend/src` contains the console, inbox, device management and service worker.
  `frontend/public` holds static assets. `pnpm run build:ui` emits `dist/`.
- `src/messages` handles intake, masking and history. `src/database.ts` manages
  schema creation, settings and scheduled cleanup.
- `src/agent` handles the per-topic queue, Pi session and seven direct tools.
  `search_messages`, `get_message_context` and `get_reply_chain` stay in the current
  topic. `search_wiki` ranks cached Markdown documents and returns up to five.
  `read_wiki` reads a guide by path. `search_issues` and `read_issue` access only
  the configured public repository.
- `src/moderation` classifies messages, creates reviews and sends notifications.
  `src/admin` handles login, admin queries and approval actions.

## Group welcome and verification

Use comma-separated numeric chat IDs in Worker secrets or in `[vars]` in
`wrangler.toml`. Choose one location per variable.

- `GREET_CHAT_IDS` sends an English and Chinese welcome when Telegram announces new members.
- `VERIFY_CHAT_IDS` enables the bilingual **Verify / 点击验证** button in supergroups.
  It takes priority over `GREET_CHAT_IDS`. These initial values are migrated into D1, then managed in the console.

Authenticated `GET /admin/status?bot=<bot_id>&verification=1` checks bot permissions and
returns counts and deletion rights for public verification groups without revealing chat IDs.

Give the bot permission to restrict members as a supergroup administrator.
On receiving a join event it mutes the new member, then sends the button.
Telegram may deliver the event after the member's first message. If sending fails,
the bot attempts to restore default permissions before Telegram retries the update.

D1 keeps the latest verification per bot, group and user. The button matches
one message and one challenge. Duplicate updates and stale buttons cannot
complete a new challenge. There is no automatic unmute timer. Leaving the group
or receiving a manual restriction change invalidates the previous challenge.

After removing groups from the verification list, run **初始化机器人** again to
release outstanding verification mutes for those groups. If a prompt is deleted
or Telegram cannot deliver a permission change, review the member manually.

## GitHub Actions

Pull requests run type checking and a Wrangler dry run using `wrangler.toml.template`.
Pushes to `main` and manual runs on `main` also deploy after both checks pass.
Wrangler output is hidden in CI. Run `pnpm run check` and `pnpm run build` locally for diagnostics.

From the repository root, configure the deployment secrets with GitHub CLI.
The Cloudflare token needs Workers Scripts Edit and D1 Edit for deployment
and automatic database creation in the target account.

```bash
gh secret set CLOUDFLARE_ACCOUNT_ID
gh secret set CLOUDFLARE_API_TOKEN
gh secret set WRANGLER_TOML < wrangler.toml
```

Repeat the last command whenever the production TOML changes. Keep bot tokens,
the OpenAI key and the admin secret in Cloudflare Worker secrets as shown above.

The workflow also accepts each of the six `*_CHAT_IDS` lists as an independent
GitHub Actions secret. A nonempty value replaces only the corresponding Worker
secret on deployment. Omitted values preserve existing Worker secrets. To turn
off an entire list managed through Actions, remove its GitHub secret and then
delete the corresponding Worker secret. Keep list values out of the TOML when
using secrets.

## References

- https://github.com/Tsuk1ko/cfworker-middleware-telegraf
