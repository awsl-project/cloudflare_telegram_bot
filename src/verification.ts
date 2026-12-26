import type { Telegram } from "telegraf";
import type { ChatMember, ChatPermissions } from "telegraf/types";
import type { Bindings } from "./type";
import { botId as idOf, profile, telegramGroups } from "./profiles";
import { effectiveRules } from "../shared/admin";

async function verifying(env: Bindings, telegram: Telegram) {
    const bot = await profile(env, idOf(telegram.token));
    return new Set(telegramGroups(env,bot.id).filter(g => effectiveRules(bot, g.id).switches.verify).map(g => g.id));
}

type Status = "joining" | "pending" | "verifying" | "verified" | "retry" | "retry_muted" | "cancelled" | "expired";

export async function initVerification(db: D1Database) {
    await db.prepare(`CREATE TABLE IF NOT EXISTS verifications (
        bot_id INTEGER NOT NULL,
        chat_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        event_date INTEGER NOT NULL,
        update_id INTEGER NOT NULL,
        challenge TEXT NOT NULL,
        status TEXT NOT NULL,
        message_id INTEGER,
        updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
        PRIMARY KEY (bot_id, chat_id, user_id)
    )`).run();
}

export function isMuted(member: ChatMember) {
    return member.status === "restricted" && member.is_member &&
        member.until_date === 0 && !member.can_send_messages;
}

// Telegram removes the individual restriction only when every permission is true.
const unrestricted = {
    can_send_messages: true, can_send_audios: true, can_send_documents: true,
    can_send_photos: true, can_send_videos: true, can_send_video_notes: true,
    can_send_voice_notes: true, can_send_polls: true, can_send_other_messages: true,
    can_add_web_page_previews: true, can_change_info: true, can_invite_users: true,
    can_pin_messages: true, can_manage_topics: true, can_react_to_messages: true,
    can_edit_tag: true,
};

export class Verification {
    constructor(
        private db: D1Database,
        private telegram: Telegram,
        private chat: number,
        private user: number,
    ) {}

    private get key() {
        return [Number(this.telegram.token.split(":")[0]), this.chat, this.user];
    }

    async hasDefaultPermissions(member: ChatMember) {
        if (member.status === "member") return true;
        if (member.status !== "restricted" || !member.is_member || member.until_date !== 0 || !member.can_send_messages) return false;
        const chat = await this.telegram.getChat(this.chat);
        if (chat.type !== "supergroup" || !chat.permissions?.can_send_messages) return false;
        return Object.entries(chat.permissions).every(([key, value]) => member[key as keyof ChatPermissions] === value);
    }

    async begin(date: number, update: number, muted: boolean) {
        const challenge = crypto.randomUUID();
        const result = await this.db.prepare(`
            INSERT INTO verifications (bot_id, chat_id, user_id, event_date, update_id, challenge, status)
            SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'joining'
            WHERE ?7 = 0 OR EXISTS (
                SELECT 1 FROM verifications WHERE bot_id=?1 AND chat_id=?2 AND user_id=?3
                AND status IN ('left', 'pending', 'joining')
            )
            ON CONFLICT (bot_id, chat_id, user_id) DO UPDATE SET
                event_date=?4, update_id=?5, challenge=?6, status='joining', message_id=NULL, updated_at=unixepoch()
            WHERE (event_date, update_id) < (?4, ?5)
               OR ((event_date, update_id) = (?4, ?5) AND status='retry')
        `).bind(...this.key, date, update, challenge, Number(muted)).run();
        if (result.meta.changes) return { challenge, resuming: false };
        const retry = await this.db.prepare(`
            UPDATE verifications SET status='joining', updated_at=unixepoch(), challenge=?
            WHERE bot_id=? AND chat_id=? AND user_id=? AND event_date=? AND update_id=?
              AND message_id IS NULL AND (status='retry_muted'
                OR (status IN ('joining','verifying') AND updated_at < unixepoch()-90))
        `).bind(challenge, ...this.key, date, update).run();
        return retry.meta.changes ? { challenge, resuming: true } : null;
    }

    async invalidate(date: number, update: number, left: boolean) {
        await this.db.prepare(`
            UPDATE verifications SET status=CASE
                WHEN ?=1 AND status IN ('joining','pending','verifying','left') THEN 'left'
                ELSE 'cancelled' END, event_date=?, update_id=?, updated_at=unixepoch()
            WHERE bot_id=? AND chat_id=? AND user_id=? AND (event_date, update_id) < (?, ?)
        `).bind(Number(left), date, update, ...this.key, date, update).run();
    }

    async transition(challenge: string, from: Status, to: Status, messageId?: number) {
        const result = await this.db.prepare(`
            UPDATE verifications SET status=?, updated_at=unixepoch(), message_id=coalesce(?, message_id)
            WHERE bot_id=? AND chat_id=? AND user_id=? AND challenge=? AND status=?
        `).bind(to, messageId ?? null, ...this.key, challenge, from).run();
        return result.meta.changes === 1;
    }

    async restore(challenge: string, messageId: number | null) {
        const rollback = messageId === null;
        const initial = rollback ? "joining" : "pending";
        const claim = await this.db.prepare(`
            UPDATE verifications SET status='verifying', updated_at=unixepoch()
            WHERE bot_id=? AND chat_id=? AND user_id=? AND challenge=? AND message_id IS ?
            AND (status=? OR (status='verifying' AND updated_at < unixepoch()-90))
        `).bind(...this.key, challenge, messageId, initial).run();
        if (!claim.meta.changes) return false;

        try {
            const member = await this.telegram.getChatMember(this.chat, this.user);
            if (!isMuted(member)) {
                await this.transition(challenge, "verifying", "cancelled");
                return false;
            }
            const active = await this.db.prepare(`
                SELECT 1 FROM verifications WHERE bot_id=? AND chat_id=? AND user_id=?
                AND challenge=? AND status='verifying'
            `).bind(...this.key, challenge).first();
            if (!active) return false;
            await this.telegram.restrictChatMember(this.chat, this.user, {
                permissions: unrestricted,
                use_independent_chat_permissions: true,
            });
            return await this.transition(challenge, "verifying", rollback ? "retry" : "verified");
        } catch (error) {
            await this.transition(challenge, "verifying", rollback ? "retry_muted" : "pending");
            throw error;
        }
    }
}

export async function releaseDisabledGroups(env: Bindings, telegram: Telegram) {
    const botId = Number(telegram.token.split(":")[0]);
    const rows = await env.DB.prepare(`
        SELECT chat_id, user_id, challenge, message_id FROM verifications
        WHERE bot_id=? AND status='pending'
    `).bind(botId).all<{ chat_id: number; user_id: number; challenge: string; message_id: number }>();
    const enabled = await verifying(env, telegram);
    for (const row of rows.results) {
        if (enabled.has(String(row.chat_id))) continue;
        const session = new Verification(env.DB, telegram, row.chat_id, row.user_id);
        await session.restore(row.challenge, row.message_id);
    }
}

export async function verificationStatus(env: Bindings, telegram: Telegram) {
    const chats = await verifying(env, telegram);
    const botId = Number(telegram.token.split(":")[0]);
    const counts = { configured: chats.size, ready: 0, unsupported: 0, missingRights: 0, unavailable: 0 };
    const publicGroups: { username: string; canDeleteMessages: boolean }[] = [];
    for (const id of chats) {
        try {
            const chat = await telegram.getChat(id);
            if (chat.type !== "supergroup") {
                counts.unsupported++;
                continue;
            }
            const member = await telegram.getChatMember(chat.id, botId);
            if (chat.username) {
                publicGroups.push({
                    username: chat.username,
                    canDeleteMessages: member.status === "creator" ||
                        (member.status === "administrator" && member.can_delete_messages === true),
                });
            }
            if (member.status === "creator" || (member.status === "administrator" && member.can_restrict_members)) {
                counts.ready++;
            } else {
                counts.missingRights++;
            }
        } catch {
            counts.unavailable++;
        }
    }
    return { ...counts, publicGroups };
}
