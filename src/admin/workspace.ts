import { groupFeatures, settingLimits, type Settings } from "../../shared/admin";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { chatIds, modelId } from "../utils";
import { settings } from "../database";
import { vapid } from "../moderation/push";

export const workspace = new Hono<HonoCustomType>();

workspace.get("/summary", async (c) => {
    const db = c.env.DB;
    const ready = !!(await db.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions'").first());
    const groups = new Set<string>();
    const keys = Object.keys(groupFeatures) as (keyof typeof groupFeatures)[];
    const lists = keys.map((key) => chatIds(c.env[key]));
    for (const set of lists) for (const id of set) groups.add(id);
    const config = {
        ready,
        groups: [...groups].map((id) => ({ id, flags: lists.map((s) => s.has(id)) })),
        model: modelId(c.env),
        pushKey: vapid(c.env)?.publicKey,
        bot: c.env.BOT_NAME,
    };
    if (!ready) return c.json(config);
    const [stats, activity, devices] = await db.batch([
        db.prepare(`SELECT (SELECT count(*) FROM reviews WHERE status='pending' AND created>unixepoch()-86400) AS pending,
            (SELECT count(*) FROM reviews WHERE status='deleted' AND modified>unixepoch()-86400) AS removed,
            (SELECT count(*) FROM messages WHERE sent>unixepoch()-86400 AND body IS NOT NULL) AS total,
            (SELECT count(*) FROM verifications WHERE status='pending') AS verifying`),
        db.prepare(`SELECT sent/3600 AS hour,count(*) AS total FROM messages
            WHERE sent>unixepoch()-86400 AND body IS NOT NULL GROUP BY hour ORDER BY hour`),
        db.prepare("SELECT id,device,created FROM subscriptions ORDER BY created DESC"),
    ]);
    return c.json({
        ...config,
        stats: stats.results[0],
        activity: activity.results,
        devices: devices.results,
        settings: await settings(db),
    });
});

workspace.post("/settings", async (c) => {
    const input = await c.req.json<Settings>().catch(() => null);
    if (!input) return c.text("Invalid settings", 400);
    const { days, count, cooldown } = input;
    for (const key of Object.keys(settingLimits) as (keyof Settings)[]) {
        const n = input[key];
        if (!Number.isSafeInteger(n) || n < 0 || n > settingLimits[key])
            return c.text("Invalid settings", 400);
    }
    await c.env.DB.prepare("INSERT OR REPLACE INTO settings VALUES (1,?)")
        .bind(JSON.stringify({ days, count, cooldown }))
        .run();
    return c.json({ ok: true });
});
