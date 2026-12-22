import { createHash } from "node:crypto";
import { Telegram } from "telegraf";
import type { Bindings } from "../type";
import { sender } from "../messages/store";
import { chatIds, getTelegramTokens } from "../utils";

export type Review = {
    id: string;
    scope: string;
    mid: number;
    rev: number;
    status: string;
    created: number;
    sender: string;
    user_id: number | null;
};

export async function target(env: Bindings, r: Review) {
    const matches = (id: number) => sender(env, r.scope, id) === r.sender;
    if (r.user_id) return matches(r.user_id) ? r.user_id : null;
    const [bot, chat] = r.scope.split(":").map(Number);
    const rows = await env.DB.prepare(
        "SELECT user_id FROM verifications WHERE bot_id=? AND chat_id=? LIMIT 1001",
    )
        .bind(bot, chat)
        .all<{ user_id: number }>();
    if (rows.results.length > 1000) return null;
    const users = rows.results.filter((row) => matches(row.user_id));
    return users.length === 1 ? users[0].user_id : null;
}

export async function selection(db: D1Database, r: Review) {
    const { results } = await db
        .prepare(
            `SELECT mid,rev FROM messages m WHERE scope=? AND sender=? AND mid!=? AND deleted_at IS NULL AND sent>unixepoch()-172800
         AND (body IS NOT NULL OR EXISTS (SELECT 1 FROM reviews WHERE scope=m.scope AND mid=m.mid
             AND rev=m.rev AND status IN ('pending','ignored','mistake')))
         ORDER BY mid`,
        )
        .bind(r.scope, r.sender, r.mid)
        .all<{ mid: number; rev: number }>();
    results.push({ mid: r.mid, rev: r.rev });
    const version = createHash("sha256").update(JSON.stringify(results)).digest("hex");
    return { ids: results.map((m) => m.mid), version };
}

export async function remove(env: Bindings, r: Review, version?: string, ban = false) {
    const [bot, chat] = r.scope.split(":");
    const token = getTelegramTokens(env).find((t) => t.startsWith(bot + ":"));
    if (!token || !chatIds(env.MODERATION_CHAT_IDS).has(chat)) return 403;
    const db = env.DB;
    const batch = version ? await selection(db, r) : null;
    if (batch && version !== batch.version) return 409;
    const api = new Telegram(token);
    const chatId = Number(chat);
    if (ban) {
        const user = await target(env, r);
        if (!user || user === Number(bot)) return 403;
        const member = await api.getChatMember(chatId, user);
        if (
            member.user.id !== user ||
            member.user.is_bot ||
            ["administrator", "creator"].includes(member.status)
        )
            return 403;
        await api.banChatMember(chatId, user, undefined, { revoke_messages: true });
        await db.batch([
            db
                .prepare(
                    `UPDATE reviews SET status='deleted',modified=unixepoch()
                WHERE scope=? AND sender=? AND (status='pending' OR id=?)`,
                )
                .bind(r.scope, r.sender, r.id),
            db.prepare("UPDATE messages SET deleted_at=unixepoch() WHERE deleted_at IS NULL AND scope=? AND sender=?").bind(r.scope, r.sender),
        ]);
        return 200;
    }
    const ids = batch?.ids ?? [r.mid];
    for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        if (batch) await api.deleteMessages(chatId, chunk);
        else await api.deleteMessage(chatId, r.mid);
        const args = [r.scope, r.sender, JSON.stringify(chunk)];
        await db.batch([
            db
                .prepare(
                    `UPDATE reviews SET status='deleted',modified=unixepoch()
                WHERE scope=? AND sender=? AND mid IN (SELECT value FROM json_each(?))
                AND (status='pending' OR id=?)`,
                )
                .bind(...args, r.id),
            db
                .prepare(
                    `UPDATE messages SET deleted_at=unixepoch() WHERE deleted_at IS NULL AND scope=? AND sender=?
                AND mid IN (SELECT value FROM json_each(?))`,
                )
                .bind(...args),
        ]);
    }
    return 200;
}
