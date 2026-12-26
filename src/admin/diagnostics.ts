import { Hono } from "hono";
import { Telegram, TelegramError } from "telegraf";
import type { HonoCustomType } from "../type";
import { resolveScope } from "../profiles";
import { telegramActor } from "../messages/actor";

function lookupFailure(error: unknown) {
    if (!(error instanceof TelegramError)) return { reason: "request_failed" };
    const reason = error.description.replace(/^Bad Request: /i, "").toLowerCase().replaceAll(" ", "_");
    const known = ["user_not_found", "member_not_found", "user_id_invalid", "participant_id_invalid",
        "user_not_participant", "user_deactivated", "peer_id_invalid", "chat_admin_required"];
    return { code: error.code, reason: known.includes(reason) ? reason : "telegram_error" };
}

const pageSize = 16;
export const diagnostics = new Hono<HonoCustomType>();

diagnostics.get("/diagnostics", async (c) => {
    const scope = c.req.query("scope") ?? "";
    const after = c.req.query("after") ?? "0";
    const view = c.req.query("view") ?? "members";
    if (view !== "members" && view !== "administrators") return c.text("Invalid view", 400);
    if (!/^\d+:-\d+$/.test(scope) || !/^\d+$/.test(after) || !Number.isSafeInteger(+after))
        return c.text("Invalid scope or cursor", 400);
    const access = await resolveScope(c.env, scope);
    if (!access?.verify) return c.text("Unknown group", 403);

    const api = new Telegram(access.token);
    const chatId = Number(access.chat);
    const chat = await api.getChat(chatId).catch(() => null);
    if (!chat || chat.type !== "supergroup" || chat.id !== chatId) return c.text("Group unavailable", 502);
    if (view === "administrators") {
        const params = { chat_id: chatId, return_bots: true };
        const admins = await api.callApi("getChatAdministrators", params).catch(() => null);
        if (!admins) return c.text("Administrators unavailable", 502);
        const administrators = admins.map((admin) => ({
            actor: admin.is_anonymous ? undefined : telegramActor(admin.user),
            username: admin.is_anonymous ? null : admin.user.username ?? null,
            role: admin.status,
            bot: admin.user.is_bot,
            self: admin.user.id === Number(access.bot),
            canBan: admin.status === "creator" || admin.can_restrict_members === true,
        }));
        return c.json({ administrators });
    }

    const defaultCanSend = chat.permissions?.can_send_messages ?? null;
    const memberCount = await api.getChatMembersCount(chatId).catch(() => null);
    const { results } = await c.env.DB.prepare(
        `SELECT rowid AS cursor,user_id,status FROM verifications
         WHERE bot_id=? AND chat_id=? AND rowid>? ORDER BY rowid LIMIT ?`,
    ).bind(Number(access.bot), chatId, +after, pageSize + 1).all<{ cursor: number; user_id: number; status: string }>();

    const page = results.slice(0, pageSize);
    const next = results.length > pageSize ? page.at(-1)?.cursor : null;
    const members = [];
    for (let i = 0; i < page.length; i += 4) {
        const batch = await Promise.all(page.slice(i, i + 4).map(async (row) => {
            const info = { actor: {id:String(row.user_id)}, verification: row.status };
            const member = await api.getChatMember(chatId, row.user_id).catch(lookupFailure);
            if ("reason" in member || member.user.id !== row.user_id) {
                const failure = "reason" in member ? member : { reason: "identity_mismatch" };
                return { ...info, status: "unknown", inGroup: null, canSend: null, ...failure };
            }
            info.actor = telegramActor(member.user);
            const { status } = member;
            if (status === "restricted") return {
                ...info, status, inGroup: member.is_member, until: member.until_date,
                canSend: member.is_member ? member.can_send_messages : null,
            };
            if (status === "left" || status === "kicked")
                return { ...info, status, inGroup: false, canSend: null, until: status === "kicked" ? member.until_date : undefined };
            return { ...info, status, inGroup: true, canSend: status === "member" ? defaultCanSend : true };
        }));
        members.push(...batch);
    }
    return c.json({ defaultCanSend, slowModeSeconds: chat.slow_mode_delay ?? 0, memberCount, members, next });
});
