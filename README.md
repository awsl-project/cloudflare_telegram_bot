# cloudflare telegram bot

use `cloudflare worker` and `telegraf` to create a telegram bot

## config

```bash
# modify wrangler.toml
cp wrangler.toml.template wrangler.toml
pnpm i
wrangler secret put TELEGRAM_BOT_TOKENS
wrangler secret put OPENAI_API_KEY
wrangler secret put ADMIN_SECRET
# wrangler secret put GREET_CHAT_IDS
# wrangler secret put VERIFY_CHAT_IDS
pnpm run deploy
```

Keep the `[[d1_databases]]` block in both the local and deployment TOML.
Wrangler creates or reuses `cloudflare-telegram-bot-db` and binds it as `DB`.
Use a different database name if you need an isolated deployment.

After deploying, open the Worker URL, enter `ADMIN_SECRET` and click **初始化机器人**.
This creates the D1 table if needed, then registers authenticated webhooks
and synchronizes commands. Existing installations must run this once after
upgrading or Telegram updates will be rejected.

## Group welcome and verification

Use comma-separated numeric chat IDs in Worker secrets or in `[vars]` in
`wrangler.toml`. Choose one location per variable.

- `GREET_CHAT_IDS` sends an English and Chinese welcome when Telegram announces new members.
- `VERIFY_CHAT_IDS` enables the bilingual **Verify / 点击验证** button in supergroups.
  It takes priority over `GREET_CHAT_IDS`. Groups on neither list are ignored.

Set `VERIFY_CHAT_IDS = "GREET_CHAT_IDS"` in `[vars]` to follow the welcome list
automatically, including when the list is stored in a Worker secret.
Authenticated `GET /admin/status?verification=1` checks bot permissions and
returns counts without revealing chat IDs.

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

## References

- https://github.com/Tsuk1ko/cfworker-middleware-telegraf
