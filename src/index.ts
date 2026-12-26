import { migrateGlobal } from "./migrations/discord-global";
import { interactions } from "./discord/interactions";
import { syncWiki } from "./agent/wiki";
import { Hono } from "hono";

import { runtime } from "./config";
import type { WorkerEnv, HonoCustomType } from "./type";
import { telegramWebhooks } from "./telegram";
import { identifyBots, migrateBots } from "./profiles";
import { migrateWebhook } from "./admin/bots";
import { ensureMembers } from "./messages/actor";
import { syncMembers } from "./admin/actors";
import { admin } from "./admin/routes";
import { auth } from "./admin/auth";
import { syncGroupTitles } from "./groups";
import { settings } from "./settings";
import { cleanup } from "./database";
import { syncDiscordMessages } from "./discord/messages";
export { GroupAgent } from "./agent";

const app = new Hono<HonoCustomType>();

app.use("/api/*", auth);
const configure = async (c: import("hono").Context<HonoCustomType>, next: import("hono").Next) => {
    c.env = await runtime(c.env, c.executionCtx);
    if (await ensureMembers(c.env.DB)) {
        c.executionCtx.waitUntil(syncMembers(c.env, 80).catch(() => console.warn("Member migration failed")));
    }
    return next();
};
app.use("/api/*", configure);
app.use("/webhook/*", configure);
app.route("/api", admin);
app.route("/", interactions);
app.route("/", telegramWebhooks);
app.onError((_, c) => c.text("Request failed", 500));

export default {
    fetch: app.fetch,
    async scheduled(_event: ScheduledController, bindings: WorkerEnv, ctx: ExecutionContext) {
        const env = await runtime(bindings, ctx);
        if (!(await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").first())) return;
        await migrateBots(env);
        await migrateGlobal(env).catch(() => console.warn("Discord migration failed"));
        await identifyBots(env).catch(() => console.warn("Bot identity sync failed"));
        const config = await settings(env.DB);
        await cleanup(env, config).catch(() => console.warn("Cleanup failed"));
        await migrateWebhook(env).catch(() => console.warn("Telegram migration failed"));
        await syncGroupTitles(env, false).catch(() => console.warn("Group title sync failed"));
        await syncDiscordMessages(env).catch(() => console.warn("Discord message sync failed"));
        await syncMembers(env).catch(() => console.warn("Member sync failed"));
        await syncWiki(env, config, false).catch(() => console.warn("Wiki refresh failed"));
    },
};
