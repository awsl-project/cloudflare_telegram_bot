import { runtime, saveConfig } from "../config";
import { catalog, askConflict } from "../commands/catalog";
import { discordChannels } from "../groups";
import { enableServer } from "../discord/servers";
import { syncDiscord } from "../discord/commands";
import type { Bindings } from "../type";

export async function migrateGlobal(env: Bindings) {
    const row = await env.DB.prepare(`UPDATE settings SET value=json_set(value,'$.state','running')
        WHERE id=11 AND json_extract(value,'$.state')='pending' AND json_extract(value,'$.expires')>unixepoch()
        RETURNING value`).first<string>("value");
    if (!row) return;
    const job = JSON.parse(row);
    let state = "preflight";
    const results = [];
    try {
        const app = env.config.discord.find((a) => a.key === job.bot);
        if (!app || env.revision !== job.revision) return;
        const current = await catalog(env, app.key);
        if (current.version !== job.version || askConflict(current.commands)) return;
        const targets = new Set(discordChannels(env, app.key).map((c) => c.id.split(":")[0]));
        if (!targets.size || JSON.stringify([...targets].sort()) !== JSON.stringify(job.guilds)) return;
        const next = structuredClone(env.config);
        state = "discovery";
        for (const id of targets) {
            const report = { locked: 0, enabled: 0, missingView: 0, missingSend: 0 };
            const result = await enableServer(next, app, id, report);
            results.push({ id, count: result?.count, ...report });
            if (!result?.count) return;
        }
        for (const g of next.groups) {
            if (g.discordBot !== app.key) continue;
            const old = env.config.groups.find((v) => v.discordBot === app.key && v.id === g.id);
            g.flags[1] = old?.flags[1] ?? false;
        }
        state = "save";
        if (JSON.stringify(next.groups) !== JSON.stringify(env.config.groups) && !await saveConfig(env, next)) return;
        const live = await runtime(env);
        if (JSON.stringify(live.config.groups) !== JSON.stringify(next.groups)) return;
        if ((await catalog(live, app.key)).version !== job.version) return;
        state = "commands";
        if (await syncDiscord(live, app.key, true)) state = "verified";
    } finally {
        await env.DB.prepare("UPDATE settings SET value=? WHERE id=11 AND value=?")
            .bind(JSON.stringify({state, results}), row).run();
    }
}
