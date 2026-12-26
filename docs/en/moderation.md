[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/moderation.md)

# Moderation, notifications and privacy

## Audit log

Open **Audit log** (`/audit`) to filter by group, event, name, username, member ID, message ID or local date range. Select a name to view that member’s timeline for the same bot and group. Open a row for the event details and recorded time. Membership events identify the actor when available. Missing historical events cannot be reconstructed.

Select **AI rate limit (429)** to see HTTP 429 counts for classification, replies and context compaction, including successful retries. The details show the retry interval when supplied in seconds. Select **Context compaction failed** to see failed compactions and their triggers. The same AI decision can match both filters.

## Review a message

**Priority reviews** lists pending items with at least 90% confidence or multiple pending items from the same sender in that group. An administrator still confirms each action. In **Chat history**, expand a retained Telegram message from the last 48 hours and choose **Reclassify**. Confirming sends it to the configured model. Suspected ads and scams enter review even below the automatic threshold.

Enable **Ad review** for one test group or channel after [configuring the model](knowledge.md). Telegram checks new or edited member text and captions, including commands and mentions. The classifier sees the current message and must cite evidence for an ad decision. A failed model request can skip a review or automatic reply.

![A pending Telegram review with a reason and three possible actions](../images/review-en.png)

1. In **Review queue**, check the source, sender, original message, confidence and reason. Inspect available context. The score can be wrong. The model cannot delete messages.
2. Choose **False positive** for a classification mistake or **Ignore** to leave the message in place. An edit can invalidate a pending review. Refresh if someone else has acted.
3. For removal, inspect the confirmation dialog. **Telegram can preselect bulk removal and a permanent ban when available.** To delete only the flagged message, clear both options before confirming. Discord supports removing the selected message only.

Bulk removal targets messages recorded from that sender in the same group over the last 48 hours, including ordinary conversation. The server rechecks the selection. Refresh after a partial failure or changed selection. Ban requires a verified user ID and permission to restrict members. The bot verifies the ban, requests history revocation and deletes selected IDs explicitly. Older removals cannot be independently confirmed. A permanent ban lasts until an administrator lifts it.

## Notifications

Set a `mailto:` or HTTPS contact under **Settings → Push service**. First activation generates application keys. Clearing the contact pauses delivery and preserves keys. On each device, open **Notifications → Enable notifications**, then send a test. On iPhone, install the site on the Home Screen first. Check the [Access exceptions](deploy.md) if its icon is missing.

Devices can mute individual bots. Review notifications carry a review ID and configured copy. Avoid private text in notification templates. Failed delivery leaves the review available. Expired subscriptions returning 404 or 410 are removed.

## Data lifetimes

Inform members before enabling collection. Content goes to your selected model provider for classification or replies. Issue queries go to GitHub. Masking common credentials and email addresses is best effort.

| Data | Storage and expiry |
| --- | --- |
| Message history | By default, up to 100,000 messages per bot and group and up to 30 days. Zero disables the corresponding limit. Cleanup runs every 15 minutes. |
| Review data | Even without history, flagged messages can be stored. Pending items expire after 24 hours. Cleanup clears review text, reasons and temporary identity snapshots at that age. Review metadata including platform IDs expires after 90 days. |
| Sender identity | The console shows the latest known name, username and platform ID within each bot and group. Anonymous posts show only the identity supplied by the platform. Profiles linked to verification records are kept with those records. Other profiles expire after at most 30 days of inactivity. AI replies can use display names. The app distinguishes people with identical names by platform ID. |
| Topic memory | With history on, Pi Durable keeps separate SQLite sessions for mentions and automatic replies per bot, group and topic. Both use the same retained topic history. Each adds new context from the latest 20 messages and can retrieve older quotes and messages. Each session has a 32,768-token context budget with 8,192 tokens reserved. Pi Durable attempts to compact history when estimated usage exceeds 24,576 tokens. Gateway rate limits apply separately. With history off, answers use temporary memory. |
| Audit | Up to 30 days or the shorter age limit. Deleting a history row prunes the corresponding message and AI audit events. |

**Shortening retention can permanently remove existing records at the next cleanup.** When both limits are disabled, there is no fallback expiry for history. Pruning the earliest session context resets that topic. Edits may remain in existing model memory. Removed messages remain in admin history until retention applies and are excluded from future D1 context and tool lookups. Temporary job and deduplication records can exist even with history disabled.

See [moderation and audit](development.md) for troubleshooting.
