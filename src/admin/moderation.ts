import { audit } from "../audit";
import { createHash } from "node:crypto";
import { Telegram, TelegramError } from "telegraf";
import type { Bindings } from "../type";
import { legacySender } from "../messages/actor";
import { resolveScope } from "../profiles";

export type Review<M = number> = {
    id: string;
    scope: string;
    mid: M;
    rev: number;
    status: string;
    created: number;
    sender: string;
    user_id: number | null;
};

export async function target(env: Bindings, r: Pick<Review, "scope" | "sender" | "user_id">) {
    if (/^\d+$/.test(r.sender)) {
        const id = Number(r.sender);
        return Number.isSafeInteger(id) && (!r.user_id || id === r.user_id) ? id : null;
    }
    if (!r.sender.startsWith("U-")) return null;
    const matches = (id: number) => legacySender(env, r.scope, id) === r.sender;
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

async function client(env: Bindings, r: Review) {
    const access = await resolveScope(env, r.scope);
    if (!access?.moderate) return null;
    return { api: new Telegram(access.token), chatId: Number(access.chat), botId: Number(access.bot) };
}

export async function membership(env: Bindings, r: Review, enforce = false): Promise<{ status: string; permanent: boolean } | null> {
    const chat = await client(env, r);
    if (!chat) return null;
    const { api, chatId, botId } = chat;
    const user = await target(env, r);
    if (!user || user === botId) return null;
    async function inspect(id: number) {
        const member = await api.getChatMember(chatId, id);
        if (member.user.id !== id || member.user.is_bot || ["administrator", "creator"].includes(member.status))
            return null;
        return { status: member.status, permanent: member.status === "kicked" && member.until_date === 0 };
    }
    if (!enforce) return inspect(user);
    const before = await inspect(user).catch(async error => {
        await audit(env.DB, r, "ban", { result: "precheck_failed" });
        throw error;
    });
    if (!before || before.permanent) {
        await audit(env.DB, r, "ban", { result: before ? "already_banned" : "protected", before });
        return before;
    }
    let accepted = false;
    try {
        accepted = await api.banChatMember(chatId, user, 0, { revoke_messages: true });
        if (!accepted) throw new Error("Ban failed");
        const after = await inspect(user);
        await audit(env.DB, r, "ban", { result: after?.permanent ? "confirmed" : "unconfirmed", before, after });
        return after;
    } catch (error) {
        await audit(env.DB, r, "ban", { result: accepted ? "check_failed" : "request_failed", before });
        throw error;
    }
}

export async function retryRemoval(env: Bindings, r: Review, ids: number[], ban: boolean) {
    const chat = await client(env, r);
    if (!chat) return null;
    const { results } = await env.DB.prepare(
        `SELECT mid FROM messages WHERE scope=? AND sender=? AND deleted_at IS NOT NULL
         AND sent>unixepoch()-172800 AND mid IN (SELECT value FROM json_each(?))`,
    ).bind(r.scope, r.sender, JSON.stringify(ids)).all<{ mid: number }>();
    if (results.length !== ids.length) return null;
    const member = ban ? await membership(env, r, true) : null;
    const deleted: number[] = [];
    const absent: number[] = [];
    const failed: number[] = [];
    for (const mid of ids) {
        try {
            if (await chat.api.deleteMessage(chat.chatId, mid)) deleted.push(mid);
            else failed.push(mid);
        } catch (e) {
            if (e instanceof TelegramError && e.code === 400 && /message to delete not found/i.test(e.description))
                absent.push(mid);
            else failed.push(mid);
        }
    }
    await audit(env.DB, r, "retry", { ban, deleted, absent, failed });
    return { member, deleted, absent, failed };
}

export async function remove(env: Bindings, r: Review, version?: string, ban = false) {
    const chat = await client(env, r);
    if (!chat) return 403;
    const { api, chatId } = chat;
    const db = env.DB;
    const batch = version ? await selection(db, r) : null;
    if (batch && version !== batch.version) return 409;
    if (ban) {
        const member = await membership(env, r, true);
        if (!member) return 403;
        if (!member.permanent) return 502;
    }
    const ids = batch?.ids ?? [r.mid];
    for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const removed = await (batch ? api.deleteMessages(chatId, chunk) : api.deleteMessage(chatId, r.mid))
            .catch(() => false);
        await audit(db, r, "delete", { ids: chunk, batch: !!batch, accepted: !!removed });
        if (!removed) return 502;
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
