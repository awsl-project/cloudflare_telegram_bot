[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/upgrade.md)

# Upgrade an existing installation

## Routine releases

1. Record the running Worker version and a [D1 recovery point](https://developers.cloudflare.com/d1/reference/time-travel/). Keep the current `wrangler.toml`, original Worker secrets, D1 binding and Durable Object migration history. Compare your configuration with the [template](../../wrangler.toml.template). **Never overwrite an existing TOML with the template.**
2. Install from the lockfile. Run `pnpm run check`, `pnpm test` and `pnpm run build`. Update the CI copy of TOML before deploying through Actions. Use `pnpm run deploy` for manual deployment.
3. Open the console. If prompted, select **Migrate**. No action is needed if **Settings → Database** shows **Initialized**. Check bot identities, channel assignments and retained messages. Check the Telegram connection, test `/ping` and verify a direct link such as `/bots`. API clients now use `/api/*` in place of `/admin/*`. Old page bookmarks such as `/#bots` still open. Key-based sessions may require a fresh sign-in.

## Multiple Discord bots

Record the Worker version and confirm a D1 recovery point before deploying. The first load of a single-bot configuration runs the [one-time migration](../../src/migrations/discord.ts) inside the Worker. One D1 transaction updates encrypted configuration, commands, channel records, nicknames, cursors and library access. No manual key export is needed. Discord scopes use `discord:applicationID:guildID:channelID`. Discord conversations start fresh and the old objects expire on schedule. Telegram scopes stay unchanged.

Run Observe Worker and check for `discordVersion=2`, `commandTable=1` and `unscoped=0`. Before reverting to a single-bot release, pause writes, assess changes since the recovery point and coordinate restoring D1 with the Worker rollback. The old Worker cannot read the new configuration.

## Move Discord to HTTP

For an existing installation that deployed `v2`, keep its migration history, remove the `DISCORD_GATEWAY` binding and append a new `[[migrations]]` block with an unused tag such as `tag = "v3"` and `deleted_classes = ["DiscordGateway"]`. [Deleting the class](https://developers.cloudflare.com/workers/wrangler/configuration/#migrations) removes its objects and their state. Check the deployed history first. Keep `GroupAgent`. Fresh installations use the template. Update the production TOML in Actions if used.

The upstream production workflow extends the verified `v2` history to `v3` in a temporary deployment configuration. It leaves the GitHub secret unchanged, checks the D1 recovery point before deployment and compares the D1 and `GroupAgent` bindings before and after deployment. The deletion is irreversible and blocks direct rollback to `v2`. To restore earlier business logic, rebuild and deploy it with the `v3` history and HTTP integration intact.

Save the Discord bot again to obtain the verification key, then [configure and test the endpoint](bots.md#discord). Existing channels retain command and history settings. AI answers and manual actions start off. Previous review settings are ignored. Update the Discord endpoint when changing domains.

## First upgrade from environment-based configuration

Add missing bindings and migrations in order. The template uses `v1` for `GroupAgent`. Provision a missing `ENCRYPTION_KEY` once and back it up. Keep the previous platform and service variables available for the first deployment. Do not initialize a blank database in place of the old one.

On first use the Worker imports the configuration into `console_config`, encrypts it with AES-256-GCM and verifies the read-back. It subsequently uses D1. Check the following in the **bound** database without printing ciphertext, tokens or configuration bodies.

```sql
SELECT verified, checks FROM console_config WHERE id = 1;
SELECT count(*) AS profiles FROM bot_profiles;
SELECT count(*) AS messages FROM messages;
SELECT count(*) AS reviews FROM reviews;
```

Confirm that `verified` is set and that bot and group counts match the original installation. `checks` is an import snapshot. Test the live connection separately. Only then remove legacy business variables and secrets from the Worker and CI configuration. Keep both Worker secrets and the Access pair if used. If the checks fail, stop and confirm the database ID and key before making further changes.

The profile migration runs in a batch on first profile access or a scheduled run. It marks settings row 8, preserving existing rule values, command catalogs and library grants. A feature shared by all assigned Telegram groups becomes a bot default. Other enabled groups receive overrides. Discord keeps the shared command catalog. A previous single repository becomes a global library. Rotating a token for the same Telegram ID preserves the profile. A new ID starts with group features off, no library grants and an empty command catalog.

## Moving D1 to a different name

The template uses `cloudflare-bot-console-db`. Existing deployments can keep `cloudflare-telegram-bot-db`. Changing a name in TOML alone does not transfer data. [D1 configuration updates](https://developers.cloudflare.com/api/d1/methods/edit/) do not offer a name field.

- If a move is needed, create an empty target and use [D1 export and import](https://developers.cloudflare.com/d1/best-practices/import-export-data/) in a private environment. Exports contain user data. Keep them out of logs, artifacts and Git.
- Pause writes during the final copy or reconcile changes before switching. Compare table data, indexes, triggers and sequences. Check the encrypted configuration, profiles, subscriptions, review and verification records.
- Update both database name and ID when an ID is specified. Keep the binding `DB`, Worker identity, keys and Durable Objects. Update CI secrets and monitoring. Deploy and verify the actual live binding.
- Retain the source for recovery. If the new database has received writes, reconcile them before switching back. A Worker rollback alone cannot merge database changes.

## Moving the domain

Configure Access and public callback paths on the new hostname first. Reinitialize each Telegram bot there. The verified host is stored in D1 for scheduled registration. Keep the previous route and hostname until the new callbacks work, then retire the old binding. Subscribe to push again on the new origin.
