import { Telegram, TelegramError } from "telegraf";
import type { Actor } from "../../shared/admin";
import { ensureMembers, legacySender, rememberMembers, telegramActor } from "../messages/actor";
import type { Bindings } from "../type";
import { botToken, resolveScope } from "../profiles";
import { target, type Review } from "./moderation";

export type StoredActor = { identity?: string; actor: string | null; user_id: number | null };
type Row = StoredActor & Pick<Review, "scope" | "sender"> & { state: string };

async function lookup(env: Bindings, row: Row) {
    const access = await resolveScope(env, row.scope);
    if (!access?.moderate || row.sender.startsWith("-")) return;
    const id = await target(env, row);
    if (!id) return;
    const member = await new Telegram(access.token).getChatMember(Number(access.chat), id).catch(() => null);
    if (member?.user.id !== id) return { id: String(id) };
    const actor = telegramActor(member.user);
    await rememberMembers(env, row.scope, actor);
    await env.DB.prepare(
        `UPDATE reviews SET actor=? WHERE scope=? AND sender=? AND user_id IS ? AND actor IS NULL
         AND status='pending' AND created>unixepoch()-86400`,
    )
        .bind(JSON.stringify(actor), row.scope, row.sender, row.user_id)
        .run();
    return actor;
}

export async function reviewActors<T extends Row>(env: Bindings, rows: T[]) {
    const lookups = new Map<string, Promise<Actor | undefined>>();
    return Promise.all(
        rows.map(async (row) => {
            const { actor, user_id, identity: profile, ...item } = row;
            const saved = profile || (row.state !== "expired" && actor);
            if (saved) return { ...item, actor: JSON.parse(saved) as Actor };
            if (!row.state || row.state === "expired") return item;
            const key = [row.scope, row.sender, user_id].join(":");
            if (!lookups.has(key) && lookups.size < 12) lookups.set(key, lookup(env, row));
            const identity = lookups.has(key)
                ? await lookups.get(key)
                : user_id
                  ? { id: String(user_id) }
                  : undefined;
            return { ...item, actor: identity };
        }),
    );
}

function lookupError(error: unknown) {
    if (!(error instanceof TelegramError)) throw error;
    if (error.code === 403) return "forbidden";
    if (error.code !== 400) throw error;
    if (/user not found|user_id_invalid|participant_id_invalid/i.test(error.description)) return "user_not_found";
    if (/chat not found/i.test(error.description)) return "chat_not_found";
    if (/user is deactivated/i.test(error.description)) return "deactivated";
    return "bad_request";
}

async function resolveMember(api: Telegram, chat: string, id: string, saved: Actor, review: string | null) {
    const member = await api.getChatMember(Number(chat), Number(id)).catch(lookupError);
    const user = typeof member !== "string" && String(member.user.id) === id ? member.user : null;
    const actor = user ? telegramActor(user) : saved;
    if (actor.name) return actor;
    const reason = typeof member === "string" ? member : user ? "empty_" + member.status : "mismatch";
    const info = await api.getChat(Number(id)).catch(lookupError);
    const profile = typeof info !== "string" && info.type === "private" && String(info.id) === id
        ? telegramActor(info) : null;
    if (profile?.name) return { ...profile, lookup: reason + ":profile" };
    const previous: Actor | null = review && JSON.parse(review);
    if (previous?.id === id && previous.name) return { ...previous, lookup: reason + ":review" };
    const result = typeof info === "string" ? info : profile ? "empty" : "mismatch";
    return { id, username: actor.username || profile?.username || saved.username, lookup: reason + ":" + result };
}

export async function syncMembers(env: Bindings, limit = 20) {
    const db = env.DB;
    await ensureMembers(db);
    const { results } = await db
        .prepare(
            `SELECT scope,user_id FROM (
            SELECT bot_id||':'||chat_id AS scope,user_id FROM verifications
            UNION SELECT scope,user_id FROM reviews WHERE user_id IS NOT NULL AND created>unixepoch()-86400
        ) v WHERE NOT EXISTS (SELECT 1 FROM member_profiles p WHERE p.scope=v.scope
            AND p.id=cast(v.user_id AS TEXT)) LIMIT 200`,
        )
        .all<{ scope: string; user_id: number }>();
    if (results.length) {
        const members = results.map(({ scope, user_id }) => ({
            scope,
            id: String(user_id),
            old: legacySender(env, scope, user_id),
        }));
        for (const scope of [...new Set(results.map((row) => row.scope))].slice(0, 4)) {
            const access = await resolveScope(env, scope);
            if (!access) continue;
            const params = { chat_id: Number(access.chat), return_bots: true };
            const admins = await new Telegram(access.token)
                .callApi("getChatAdministrators", params)
                .catch(() => null);
            if (!admins) continue;
            const actors = admins.filter((a) => !a.is_anonymous).map((a) => telegramActor(a.user));
            await rememberMembers(env, scope, ...actors);
            for (const actor of actors)
                members.push({ scope, id: actor.id, old: legacySender(env, scope, actor.id) });
        }
        const data = JSON.stringify(members);
        const map =
            "WITH ids AS (SELECT value->>'scope' AS scope,value->>'id' AS id,value->>'old' AS old FROM json_each(?))";
        await db.batch([
            ...["messages", "reviews", "audit_events"].map((table) =>
                db
                    .prepare(
                        `${map} UPDATE ${table} AS r SET sender=ids.id FROM ids WHERE r.scope=ids.scope AND r.sender=ids.old`,
                    )
                    .bind(data),
            ),
            db
                .prepare(
                    `${map} UPDATE audit_events AS a SET detail=json_set(json_remove(detail,'$.actorAlias'),'$.operatorId',ids.id)
                FROM ids WHERE a.scope=ids.scope AND json_extract(detail,'$.actorAlias')=ids.old`,
                )
                .bind(data),
            db
                .prepare(
                    `${map} INSERT OR IGNORE INTO member_profiles(scope,id,identity,updated)
                SELECT scope,id,json_object('id',id),0 FROM ids`,
                )
                .bind(data),
        ]);
    }
    const { results: missing } = await db
        .prepare(
            `SELECT scope,id,identity, (SELECT actor FROM reviews r WHERE r.scope=p.scope
                AND r.user_id=cast(p.id AS INTEGER) AND r.created>unixepoch()-86400
                AND json_extract(actor,'$.name') IS NOT NULL ORDER BY r.created DESC LIMIT 1) AS review
            FROM member_profiles p WHERE scope NOT LIKE 'discord:%' AND cast(id AS INTEGER)>0
                AND json_extract(identity,'$.name') IS NULL AND json_extract(identity,'$.lookup') IS NULL
            ORDER BY updated,scope,id LIMIT ?`,
        )
        .bind(limit)
        .all<{ scope: string; id: string; identity: string; review: string | null }>();
    for (let i = 0; i < missing.length; i += 4) {
        const writes = await Promise.all(
            missing.slice(i, i + 4).map(async ({ scope, id, identity, review }) => {
                const [bot, chat] = scope.split(":");
                const token = botToken(env, bot);
                const enabled = env.config.groups.some((g) => g.id === chat && g.bots?.includes(bot));
                const saved = JSON.parse(identity) as Actor;
                const actor = token && enabled
                    ? await resolveMember(new Telegram(token), chat, id, saved, review)
                    : { ...saved, lookup: "disabled" };
                return db
                    .prepare(
                        "UPDATE member_profiles SET identity=?,updated=unixepoch() WHERE scope=? AND id=? AND identity=?",
                    )
                    .bind(JSON.stringify(actor), scope, id, identity);
            }),
        );
        await db.batch(writes);
    }
}
