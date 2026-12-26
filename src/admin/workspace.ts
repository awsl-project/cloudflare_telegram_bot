import { databaseStatus } from "../database";
import { groupKey, libraryKey } from "../../shared/groups";
import { syncWiki } from "../agent/wiki";
import { groups, syncGroupTitles } from "../groups";
import type { Settings } from "../../shared/admin";
import { Hono } from "hono";
import type { HonoCustomType } from "../type";
import { botId, migrateBots, profile } from "../profiles";
import { modelId, getTelegramTokens } from "../utils";
import { settings, updateSettings } from "../settings";
import { vapid } from "../moderation/push";

export const workspace = new Hono<HonoCustomType>();

workspace.get("/summary", async (c) => {
    const db = c.env.DB;
    const database = await databaseStatus(db);
    const ready = database === "ready";
    const config = {
        ready,
        database,
        groups: groups(c.env),
        model: modelId(c.env),
        services: {
            revision:c.env.revision,
            url:c.env.config.ai.url,
            protocol: c.env.config.ai.protocol ?? "chat",
            classificationFormat: c.env.config.ai.classificationFormat ?? "json",
            temperature: c.env.config.ai.temperature,
            effort: c.env.config.ai.effort,
            ai:!!c.env.config.ai.key,
            github:!!c.env.config.github,
            subject:c.env.config.push.subject,
            discordBots: c.env.config.discord.map(({ key, id, name }) => ({ key, id, name })),
        },
        pushKey: vapid(c.env)?.publicKey,

        accessEmail: c.get("accessEmail"),
    };
    if (!ready) return c.json(config);
    const bots = await Promise.all(getTelegramTokens(c.env).map(t => profile(c.env, botId(t))));
    const [stats, activity, devices, names] = await db.batch<Record<string, unknown>>([
        db.prepare(`SELECT (SELECT count(*) FROM reviews WHERE scope NOT LIKE 'discord:%' AND status='pending' AND created>unixepoch()-86400) AS pending,
            (SELECT count(*) FROM reviews WHERE scope NOT LIKE 'discord:%' AND status='deleted' AND modified>unixepoch()-86400) AS removed,
            (SELECT count(*) FROM messages WHERE sent>unixepoch()-86400 AND body IS NOT NULL) AS total,
            (SELECT count(*) FROM verifications WHERE status='pending') AS verifying`),
        db.prepare(`SELECT sent/3600 AS hour,count(*) AS total FROM messages
            WHERE sent>unixepoch()-86400 AND body IS NOT NULL GROUP BY hour ORDER BY hour`),
        db.prepare("SELECT id,device,created,json_extract(data,'$.muted') AS muted FROM subscriptions ORDER BY created DESC"),
        db.prepare("SELECT id,value FROM settings WHERE id IN (3,4,10)"),
    ]);
    const stored = (id: number) => JSON.parse(String(names.results.find(row => row.id === id)?.value ?? "{}"));
    const aliases = stored(3);
    const titles = stored(4);
    const apps = new Map(config.services.discordBots.map(({ key, name }) => [key, name]));
    for (const group of config.groups) {
        if (group.platform === "discord" && apps.size > 1) group.discordName = apps.get(group.discordBot!);
        group.nickname = aliases[groupKey(group)];
        group.title = titles[groupKey(group)] ?? group.title;
    }
    return c.json({
        ...config,
        bots,
        discordPrompts: stored(10),
        stats: stats.results[0],
        activity: activity.results,
        devices: devices.results.map(d => ({ ...d, muted: JSON.parse(String(d.muted ?? "{}")) })),
        settings: await settings(db),
    });
});

workspace.post("/groups/sync", async (c) => c.json(await syncGroupTitles(c.env)));

workspace.put("/groups/nickname", async (c) => {
    const data = await c.req.json<{ platform: string; id: string; nickname: string; bot?: string }>().catch(() => null);
    if (!data || typeof data.nickname !== "string" || data.nickname.length > 48 || /[\x00-\x1f]/.test(data.nickname))
        return c.text("Invalid nickname", 400);
    const group = groups(c.env).find((g) =>
        g.platform === data.platform && g.id === data.id && (g.discordBot ?? g.platform) === (data.bot ?? data.platform),
    );
    if (!group) return c.text("Unknown group", 404);
    const name = data.nickname.trim();
    const patch = JSON.stringify({ [groupKey(group)]: name || null });
    await c.env.DB.prepare(`INSERT INTO settings(id,value) VALUES(3,json_patch('{}',?))
        ON CONFLICT(id) DO UPDATE SET value=json_patch(settings.value,?)`)
        .bind(patch, patch)
        .run();
    return c.json({ ok: true });
});

workspace.post("/settings", async (c) => {
    await migrateBots(c.env);
    const current = await settings(c.env.DB);
    let next: Settings;
    try {
        const patch = await c.req.json();
        if (!patch || typeof patch !== "object" || Object.keys(patch).some(k => !["days", "count", "pushTitle", "pushBody", "libraries"].includes(k)))
            return c.text("Use bot settings for rule changes", 400);
        next = updateSettings(current, patch, groups(c.env).map(libraryKey));
    } catch (error) {
        if (error instanceof Error && error.message === "Overlapping document directories")
            return c.text(error.message, 409);
        return c.text("Invalid settings", 400);
    }
    await c.env.DB.prepare("INSERT OR REPLACE INTO settings VALUES (1,?)").bind(JSON.stringify(next)).run();
    return c.json({ ok: true });
});

workspace.post("/wiki/sync", async (c) => {
    const config = await settings(c.env.DB);
    if (!config.libraries.some(lib => lib.wiki)) return c.text("Wiki disabled", 400);
    const result = await syncWiki(c.env, config).catch(() => null);
    return result ? c.json(result) : c.text("Wiki unavailable", 502);
});
