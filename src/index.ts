import { interactions } from "./discord/interactions";
import { syncWiki } from "./agent/wiki";
import { Hono } from "hono";
import type { Update } from "telegraf/types";

import { HonoCustomType } from "./type";
import { getTelegramTokens, webhookSecret } from "./utils";
import { newTelegramBot } from "./telegram";
import { migrateWebhook } from "./admin/bots";
import { admin } from "./admin/routes";
import { auth } from "./admin/auth";
import { syncGroupTitles } from "./groups";
import { cleanup } from "./database";
export { DiscordGateway } from "./discord/gateway";
export { GroupAgent } from "./agent";

const app = new Hono<HonoCustomType>();

app.use("/admin/*", auth);
app.route("/admin", admin);
app.route("/", interactions);
app.onError((_, c) => c.text("Request failed", 500));

app.post("/telegram/webhook/:token_index", async (c) => {
    const { token_index } = c.req.param();
    const token = getTelegramTokens(c.env)[Number(token_index)];
    if (!token || c.req.header("X-Telegram-Bot-Api-Secret-Token") !== webhookSecret(token)) {
        return c.text("Unauthorized", 401);
    }
    await newTelegramBot(c.env, token).handleUpdate(await c.req.json<Update>());
    return c.body(null);
});

export default {
    fetch: app.fetch,
    async scheduled(_event: ScheduledController, env: HonoCustomType["Bindings"]) {
        const config = await cleanup(env);
        if (config) await migrateWebhook(env).catch(() => console.warn("Telegram migration failed"));
        if (config) await syncGroupTitles(env).catch(() => console.warn("Group title sync failed"));
        if (config && env.DISCORD_BOT_TOKEN && env.DISCORD_GATEWAY)
            await env.DISCORD_GATEWAY.getByName("bot").startGateway().catch(() => console.warn("Discord connection failed"));
        if (config?.wiki) await syncWiki(env, config).catch(() => console.warn("Wiki refresh failed"));
    },
};
