import { interactions } from "./discord/interactions";
import { syncWiki } from "./agent/wiki";
import { Hono } from "hono";

import { HonoCustomType } from "./type";
import { telegramWebhooks } from "./telegram";
import { identifyBots, migrateBots } from "./profiles";
import { migrateWebhook } from "./admin/bots";
import { admin } from "./admin/routes";
import { auth } from "./admin/auth";
import { syncGroupTitles } from "./groups";
import { settings } from "./settings";
import { cleanup } from "./database";
export { DiscordGateway } from "./discord/gateway";
export { GroupAgent } from "./agent";

const app = new Hono<HonoCustomType>();

app.use("/admin/*", auth);
app.route("/admin", admin);
app.route("/", interactions);
app.route("/", telegramWebhooks);
app.onError((_, c) => c.text("Request failed", 500));

export default {
    fetch: app.fetch,
    async scheduled(_event: ScheduledController, env: HonoCustomType["Bindings"]) {
        if (!(await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").first())) return;
        await migrateBots(env);
        await identifyBots(env).catch(() => console.warn("Bot identity sync failed"));
        const config = await settings(env.DB);
        await cleanup(env, config).catch(() => console.warn("Cleanup failed"));
        await migrateWebhook(env).catch(() => console.warn("Telegram migration failed"));
        await syncGroupTitles(env, false).catch(() => console.warn("Group title sync failed"));
        if (env.DISCORD_BOT_TOKEN && env.DISCORD_GATEWAY)
            await env.DISCORD_GATEWAY.getByName("bot").startGateway().catch(() => console.warn("Discord connection failed"));
        await syncWiki(env, config, false).catch(() => console.warn("Wiki refresh failed"));
    },
};
