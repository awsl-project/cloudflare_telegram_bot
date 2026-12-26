[Cloudflare Bot Console](../../README.md) · English · [简体中文](../zh-CN/deploy.md)

# Deploy on Cloudflare Workers

This guide assumes a **new installation**. If you have a Worker or an existing database, [upgrade in place](upgrade.md). For local development, see [the developer guide](development.md).

## 1. Prepare the project

Use Node.js 26 and the pnpm version pinned in [package.json](../../package.json). Sign in to the target Cloudflare account with Wrangler or use a scoped `CLOUDFLARE_API_TOKEN` in your shell.

```bash
git clone https://github.com/awsl-project/cloudflare-bot-console.git
cd cloudflare-bot-console
pnpm install --frozen-lockfile
cp wrangler.toml.template wrangler.toml
pnpm exec wrangler login
pnpm exec wrangler d1 create cloudflare-bot-console-db
```

Edit the ignored `wrangler.toml`. In the existing `[[d1_databases]]` block, keep `binding = "DB"` and set `database_id` to the UUID from [D1 creation](https://developers.cloudflare.com/d1/get-started/). Keep a single binding for that database. Pick a unique Worker name and optionally enable the custom domain in `routes`.

Keep `[assets]`, the [`AGENT` binding](architecture.md) for Telegram topics and Discord channel sessions and its migration tag. One cron runs every 15 minutes. Leave the two Access variables commented out for key-based login.

## 2. Deploy and set secrets

Generate a fresh encryption key with `openssl rand -hex 32` in a private terminal. **Back it up in a password manager** before entering it at the first secret prompt. Use a separate random value for the admin key. Keep both out of TOML, Git and build logs.

```bash
pnpm run check
pnpm test
pnpm run build
pnpm run deploy
pnpm exec wrangler secret put ENCRYPTION_KEY
pnpm exec wrangler secret put ADMIN_SECRET
```

[Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) persist across deployments. Replacing the encryption key without re-encrypting D1 makes the stored credentials unreadable.

| Value | Where it belongs | Purpose |
| --- | --- | --- |
| `ENCRYPTION_KEY` | Worker secret | 64 hexadecimal characters for the encrypted D1 configuration |
| `ADMIN_SECRET` | Worker secret | Admin login, signed sessions and legacy identity migration. Required with Access too |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | Optional pair in `[vars]` | Access issuer and application audience |
| Platform tokens, AI endpoint, model, API key, optional GitHub token and push contact | Console | Managed in D1. Bot names, rules and assignments also live in D1 |

Open the deployed URL. Sign in and select **Initialize** if prompted. Then [connect a bot](bots.md). The console never needs a Telegram webhook hostname in TOML.

## 3. Optional Cloudflare Access

Protect the whole hostname with a self-hosted Access application. Allow only administrators. Everyone admitted has full console access. Configure [path-specific policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/) and set the following values inside the existing `[vars]` block. Deploy again.

```toml
CF_ACCESS_TEAM_DOMAIN = "https://your-team.cloudflareaccess.com"
CF_ACCESS_AUD = "your-application-audience"
```

| Path | Access policy |
| --- | --- |
| `/webhook/discord` | Public for Discord interactions. The Worker verifies signatures |
| `/webhook/telegram/*` | Public for Telegram callbacks. The Worker still verifies the secret header |
| `/manifest.webmanifest`, `/icon.svg`, `/icon-192.png`, `/icon-512.png`, `/apple-touch-icon.png` | Public by exact path for PWA installation |
| All other paths, including `/`, `/api/*` and `/sw.js` | Require login |

Test in a signed-out browser. The console should prompt for Access, icons should load, and a GET of `/webhook/telegram/check` should return 404. If webhook requests redirect to sign-in, fix path matching before initialization.

Access mode verifies the user JWT and requires `x-admin-ui: 1` on API requests. The UI sends it automatically. The admin key cannot bypass Access. Setting only one variable blocks administration. Removing both restores key login with a 12-hour signed HttpOnly cookie. [Signing out of Access](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) can end sessions across applications.

## 4. Optional GitHub Actions

Bootstrap the Worker and both secrets first. In your own repository, set the account ID, a Cloudflare token with the required Worker, D1 and domain permissions, and the complete production TOML.

```bash
gh secret set CLOUDFLARE_ACCOUNT_ID
gh secret set CLOUDFLARE_API_TOKEN
gh secret set WRANGLER_TOML < wrangler.toml
```

Repeat the final command after changing production TOML. The [CI workflow](../../.github/workflows/ci.yml) checks types, tests and a dry run on pull requests. Pushes and manual runs on `main` also deploy. The [observation workflow](../../.github/workflows/observe.yml) checks the deployment's specific names and bindings. Adapt those checks if you renamed resources or omitted Access.
