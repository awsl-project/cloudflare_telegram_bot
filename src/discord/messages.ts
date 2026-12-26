import type { REST } from "@discordjs/rest";
import { Routes, type APIMessage } from "discord-api-types/v10";
import { discordId, discordMessageKey } from "../../shared/groups";
import { discordChannels } from "../groups";
import { rememberMembers } from "../messages/actor";
import { mask } from "../messages/store";
import type { Bindings } from "../type";
import { discord } from "./rest";

async function syncChannel(env: Bindings, rest: REST, id: string, scope: string, after?: string) {
    const channel = id.split(":")[1];
    for (let page = 0; page < 3; page++) {
        const query = new URLSearchParams({ limit: "100" });
        if (after) query.set("after", after);
        const messages = await rest.get(Routes.channelMessages(channel), { query }) as APIMessage[];
        if (!messages.length) return;
        if (messages.some((m) => m.channel_id !== channel || !discordId.test(m.id)))
            throw new Error("Invalid Discord message page");
        const latest = messages.reduce((max, m) => BigInt(m.id) > BigInt(max) ? m.id : max, "0");
        if (after && BigInt(latest) <= BigInt(after)) return;
        const rows = messages.filter((m) => m.content?.trim() && !m.webhook_id && m.author && !m.author.bot);
        const users = new Map(rows.map(({ author }) => [author.id, author]));
        await rememberMembers(env, scope, ...Array.from(users.values(), (user) => ({
            id: user.id, name: user.global_name ?? undefined, username: user.username,
        })));
        const writes = rows.map((m) =>
            env.DB.prepare(`INSERT OR IGNORE INTO messages(scope,mid,rev,sent,title,sender,body)
                VALUES (?,?,?,?,?,?,?)`).bind(
                scope, discordMessageKey(m.id), Date.parse(m.edited_timestamp || m.timestamp),
                Math.floor(Date.parse(m.timestamp) / 1000), channel, m.author.id, mask(m.content),
            ),
        );
        const path = '$."' + scope + '"';
        writes.push(env.DB.prepare(`INSERT INTO settings(id,value) VALUES(9,json_object(?,?))
            ON CONFLICT(id) DO UPDATE SET value=json_patch(settings.value,excluded.value)
            WHERE coalesce(json_extract(settings.value,?), '') < ?`)
            .bind(scope, discordMessageKey(latest), path, discordMessageKey(latest)));
        await env.DB.batch(writes);
        if (!after || messages.length < 100) return;
        after = latest;
    }
}

export async function syncDiscordMessages(env: Bindings) {
    if (!env.config.discord.length || !env.config.groups.some((g) => g.platform === "discord" && g.flags[1])) return;
    const saved = await env.DB.prepare("SELECT value FROM settings WHERE id=9").first<string>("value");
    const cursors: Record<string, string> = JSON.parse(saved ?? "{}");
    for (const app of env.config.discord) {
        const channels = discordChannels(env, app.key).filter((c) => c.keep);
        if (!app.token || !channels.length) continue;
        const rest = discord(app.token);
        for (const { id } of channels) {
            const scope = app.key + ":" + id;
            const after = cursors[scope]?.slice(1).replace(/^0+/, "");
            await syncChannel(env, rest, id, scope, after).catch(() => console.warn("Discord channel sync failed", scope));
        }
    }
}
