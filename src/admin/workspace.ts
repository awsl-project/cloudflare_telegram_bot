import { syncWiki } from "../agent/wiki";
import { groupFeatures, type Settings } from "../../shared/admin";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { chatIds, modelId } from "../utils";
import { settings, updateSettings } from "../settings";
import { vapid } from "../moderation/push";

export const workspace = new Hono<HonoCustomType>();

workspace.get("/summary", async (c) => {
    const db = c.env.DB;
    const ready = !!(await db.prepare(
        "SELECT count(*) FROM sqlite_master WHERE name IN ('subscriptions','audit_events') HAVING count(*)=2",
    ).first());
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
        accessEmail: c.get("accessEmail"),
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

workspace.get("/settings", async (c) => c.json(await settings(c.env.DB)));

workspace.post("/settings", async (c) => {
    const current = await settings(c.env.DB);
    let next: Settings;
    try {
        next = updateSettings(current, await c.req.json());
    } catch {
        return c.text("Invalid settings", 400);
    }
    await c.env.DB.prepare("INSERT OR REPLACE INTO settings VALUES (1,?)").bind(JSON.stringify(next)).run();
    return c.json({ ok: true });
});

workspace.post("/wiki/sync", async (c) => {
    const config = await settings(c.env.DB);
    if (!config.wiki) return c.text("Wiki disabled", 400);
    const result = await syncWiki(c.env, config).catch(() => null);
    return result ? c.json(result) : c.text("Wiki unavailable", 502);
});
