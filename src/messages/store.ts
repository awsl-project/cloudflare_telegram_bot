import { createHmac } from "node:crypto";
import type { Bindings } from "../type";

export const mask = (value: string) =>
    value
        .replace(
            /\b(?:sk-|ghp_|github_pat_|ghs_)[\w-]{10,}|\b\d{6,}:[\w-]{25,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/gi,
            "[redacted]",
        )
        .replace(
            /(\bbearer\s+|(?:\b[\w-]*(?:token|secret|api[_-]?key|password|passwd|authorization|cookie)|私钥|密码|密钥)["']?\s*[:=：]\s*["']?(?:bearer\s+)?)[^\s"'\x60,;}{]{4,}/gi,
            "$1[redacted]",
        )
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]");

export function sender(env: Bindings, scope: string, user: number | string) {
    return (
        "U-" +
        createHmac("sha256", env.ADMIN_SECRET)
            .update(scope + ":" + user)
            .digest("hex")
            .slice(0, 10)
    );
}

export type Incoming<M = number> = {
    scope: string;
    mid: M;
    rev: number;
    sent: number;
    title: string;
    sender: string;
    body: string;
    reply: number | null;
    topic: number | null;
};

export async function record(db: D1Database, m: Incoming<number | string>, keep: boolean) {
    const result = await db
        .prepare(
            `
        INSERT INTO messages(scope,mid,rev,sent,title,sender,body,reply,topic)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,mid) DO UPDATE SET
        rev=excluded.rev,body=excluded.body WHERE messages.rev<excluded.rev AND messages.deleted_at IS NULL`,
        )
        .bind(m.scope, m.mid, m.rev, m.sent, m.title, m.sender, keep ? m.body : null, m.reply, m.topic)
        .run();
    return result.meta.changes > 0;
}

export const topicKey = (scope: string, topic: number | null) => scope + ":topic:" + (topic ?? 0);

export async function history(db: D1Database, scope: string, topic: number | null, before: number | string, limit: number) {
    const rows = await db
        .prepare(
            `SELECT mid,sender,body,reply,sent FROM messages WHERE scope=? AND topic IS ? AND mid<?
        AND body IS NOT NULL AND deleted_at IS NULL ORDER BY mid DESC LIMIT ?`,
        )
        .bind(scope, topic, before, limit)
        .all<Incoming>();
    return rows.results.reverse().map((row) => ({ ...row, body: row.body.slice(0, 800) }));
}
