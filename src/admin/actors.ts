import { Telegram } from "telegraf";
import type { Actor } from "../../shared/admin";
import { telegramActor } from "../messages/actor";
import type { Bindings } from "../type";
import { resolveScope } from "../profiles";
import { target, type Review } from "./moderation";

export type StoredActor = { actor: string | null; user_id: number | null };
type Row = StoredActor & Pick<Review, "scope" | "sender"> & { state: string };

async function lookup(env: Bindings, row: Row) {
    const access = await resolveScope(env, row.scope);
    if (!access?.moderate || !row.sender.startsWith("U-")) return;
    const id = await target(env, row);
    if (!id) return;
    const member = await new Telegram(access.token).getChatMember(Number(access.chat), id).catch(() => null);
    if (member?.user.id !== id) return { id: String(id) };
    const actor = telegramActor(member.user);
    await env.DB.prepare(
        `UPDATE reviews SET actor=? WHERE scope=? AND sender=? AND user_id IS ? AND actor IS NULL
         AND status='pending' AND created>unixepoch()-86400`,
    )
        .bind(JSON.stringify(actor), row.scope, row.sender, row.user_id)
        .run();
    return actor;
}

export async function pendingActors<T extends Row>(env: Bindings, rows: T[]) {
    const lookups = new Map<string, Promise<Actor | undefined>>();
    return Promise.all(
        rows.map(async (row) => {
            const { actor, user_id, ...item } = row;
            if (row.state !== "pending") return item;
            if (actor) return { ...item, actor: JSON.parse(actor) as Actor };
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
