import { interactions } from "./discord/interactions";
import { syncWiki } from "./agent/wiki";
import { Hono } from "hono";
import type { Update } from "telegraf/types";

import { HonoCustomType } from "./type";
import { getTelegramTokens, webhookSecret } from "./utils";
import { newTelegramBot } from "./telegram";
import { migrateWebhook, telegramPrefix } from "./admin/bots";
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
app.onError((_, c) => c.text("Request failed", 500));

app.on("POST", [telegramPrefix + ":token_index", "/telegram/webhook/:token_index"], async (c) => {
    const token_index = c.req.param("token_index") ?? "";
    if (!/^(0|[1-9]\d*)$/.test(token_index)) return c.notFound();
    const token = getTelegramTokens(c.env)[Number(token_index)];
    if (!token || c.req.header("X-Telegram-Bot-Api-Secret-Token") !== webhookSecret(token)) {
        return c.text("Unauthorized", 401, { "X-Webhook-Channel": "telegram" });
    }
    await newTelegramBot(c.env, token).handleUpdate(await c.req.json<Update>());
    return c.body(null);
});

export default {
    fetch: app.fetch,
    async scheduled(_event: ScheduledController, env: HonoCustomType["Bindings"]) {
        if (!(await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").first())) return;
        const config = await settings(env.DB);
        await cleanup(env, config).catch(() => console.warn("Cleanup failed"));
        await migrateWebhook(env).catch(() => console.warn("Telegram migration failed"));
        await syncGroupTitles(env, false).catch(() => console.warn("Group title sync failed"));
        if (env.DISCORD_BOT_TOKEN && env.DISCORD_GATEWAY)
            await env.DISCORD_GATEWAY.getByName("bot").startGateway().catch(() => console.warn("Discord connection failed"));
        await syncWiki(env, config, false).catch(() => console.warn("Wiki refresh failed"));
    },
};
