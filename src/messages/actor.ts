import type { Chat, User } from "telegraf/types";
import type { Actor } from "../../shared/admin";
import type { Bindings } from "../type";
import { createHmac } from "node:crypto";

export function legacySender(env: Bindings, scope: string, user: number | string) {
    return (
        "U-" +
        createHmac("sha256", env.ADMIN_SECRET)
            .update(scope + ":" + user)
            .digest("hex")
            .slice(0, 10)
    );
}

export function telegramActor(from: User | Chat): Actor {
    const name = "title" in from ? from.title : [from.first_name, from.last_name].filter(Boolean).join(" ");
    return {
        id: String(from.id),
        name: name.trim() || undefined,
        username: "username" in from ? from.username : undefined,
    };
}

const ready = new WeakSet<D1Database>();

export async function ensureMembers(db: D1Database) {
    if (ready.has(db)) return;
    const tables = await db
        .prepare("SELECT name FROM sqlite_master WHERE name IN ('verifications','member_profiles')")
        .all<{ name: string }>();
    if (tables.results.some((row) => row.name === "member_profiles")) {
        ready.add(db);
        return false;
    }
    await db
        .prepare(
            `CREATE TABLE IF NOT EXISTS member_profiles (
        scope TEXT NOT NULL, id TEXT NOT NULL, identity TEXT NOT NULL,
        updated INTEGER NOT NULL, PRIMARY KEY(scope,id))`,
        )
        .run();
    ready.add(db);
    return tables.results.length > 0;
}

export async function rememberMembers(env: Bindings, scope: string, ...actors: Actor[]) {
    if (!actors.length) return;
    await ensureMembers(env.DB);
    await env.DB.batch(
        actors.map((actor) =>
            env.DB.prepare(
                `INSERT INTO member_profiles(scope,id,identity,updated)
        VALUES (?,?,?,unixepoch()) ON CONFLICT(scope,id) DO UPDATE SET
        identity=excluded.identity,updated=excluded.updated`,
            ).bind(scope, actor.id, JSON.stringify(actor)),
        ),
    );
}

export const displayNameSql = `(SELECT coalesce(json_extract(identity,'$.name'),json_extract(identity,'$.username'))
    FROM member_profiles p WHERE p.scope=messages.scope AND p.id=messages.sender)`;
