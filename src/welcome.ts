import { chinese } from "./language";
import { audit } from "./audit";
import { rememberMembers, telegramActor } from "./messages/actor";
import { resolveScope, scopedSettings } from "./profiles";
import { Markup, type Telegraf } from "telegraf";
import { message } from "telegraf/filters";
import { join, mention } from "telegraf/format";
import type { ChatMember } from "telegraf/types";
import type { Bindings } from "./type";
import { isMuted, Verification } from "./verification";

function absent(member: ChatMember) {
    return member.status === "left" || member.status === "kicked" ||
        (member.status === "restricted" && !member.is_member);
}

function memberState(m: ChatMember) {
    return {
        status: m.status,
        member: !absent(m),
        until: "until_date" in m ? m.until_date : undefined,
        canSend: m.status === "restricted" ? m.can_send_messages : undefined,
    };
}

export function registerWelcome(bot: Telegraf, env: Bindings) {
    bot.on(message("new_chat_members"), async ctx => {
        const chat = ctx.chat;
        const access = await resolveScope(env, ctx.botInfo.id + ":" + chat.id);
        if (!access?.greet || (chat.type === "supergroup" && access.verify)) return;
        const members = ctx.message.new_chat_members.filter(user => !user.is_bot);
        if (!members.length) return;
        const users = join(members.map(user => mention(user.first_name, user)), ", ");
        return ctx.reply(join((await scopedSettings(env, access.owner, access.chat)).welcome.split("{user}"), users));
    });

    bot.on("chat_member", async (ctx, next) => {
        const { chat, from, date, old_chat_member: old, new_chat_member: current } = ctx.chatMember;
        const id = String(chat.id);
        if (current.user.is_bot) return next();
        const scope = ctx.botInfo.id + ":" + id;
        const access = await resolveScope(env, scope);
        if (!access?.verify && !access?.moderate) return next();
        const actor = from.id === ctx.botInfo.id ? "bot" : from.id === current.user.id ? "self" :
            from.is_bot ? "other_bot" : "other_user";
        await rememberMembers(env, scope, telegramActor(current.user), telegramActor(from))
            .catch(() => console.warn("Member update failed"));
        const logged = audit(env.DB, {
            scope, sender: String(current.user.id), rev: ctx.update.update_id,
        }, "membership", {
            actor, operatorId: String(from.id),
            before: memberState(old), after: memberState(current),
        }, date);
        try {
            await next();
        } finally {
            await logged;
        }
    });

    bot.on("chat_member", async ctx => {
        const { chat, from, date, old_chat_member: old, new_chat_member: current } = ctx.chatMember;
        const user = current.user;
        if (chat.type !== "supergroup" || user.is_bot || from.id === ctx.botInfo.id) return;
        const session = new Verification(env.DB, ctx.telegram, chat.id, user.id);
        const update = ctx.update.update_id;
        if (!absent(old) || absent(current)) {
            if (old.status === "restricted" || current.status === "restricted" || absent(current)) {
                await session.invalidate(date, update, current.status === "left" || (current.status === "restricted" && !current.is_member));
            }
            return;
        }
        const access = await resolveScope(env, ctx.botInfo.id + ":" + chat.id);
        if (!access?.verify) return;
        if (current.status !== "member" && (current.status !== "restricted" || current.until_date !== 0)) return;

        const scope = ctx.botInfo.id + ":" + chat.id;
        const record = (result: string, mid?: number) => audit(env.DB, {
            scope, sender: String(user.id), mid, rev: update,
        }, "verification", { result });
        const copy = await scopedSettings(env, access.owner, access.chat);
        const alreadyMuted = isMuted(current);
        const attempt = await session.begin(date, update, alreadyMuted);
        if (!attempt) return;
        const { challenge, resuming } = attempt;
        let muted = false;
        try {
            const member = await ctx.getChatMember(user.id);
            if (await session.hasDefaultPermissions(member)) {
                await ctx.telegram.restrictChatMember(chat.id, user.id, {
                    permissions: { can_send_messages: false },
                    until_date: 0,
                });
            } else if ((!resuming && !alreadyMuted) || !isMuted(member)) {
                await session.transition(challenge, "joining", "cancelled");
                await record("permissions_changed");
                return;
            }
            muted = true;
            const sent = await ctx.reply(
                join(copy.verify.split("{user}"), mention(user.first_name, user)),
                Markup.inlineKeyboard([Markup.button.callback(copy.button, `verify:${user.id}:${challenge}`)])
            );
            if (await session.transition(challenge, "joining", "pending", sent.message_id))
                await record("pending", sent.message_id);
        } catch (error) {
            await record(muted ? "challenge_failed" : "restriction_failed");
            if (muted) await session.restore(challenge, null);
            else await session.transition(challenge, "joining", resuming ? "retry_muted" : "retry");
            throw error;
        }
    });

    bot.action(/^verify:(\d+):([a-f0-9-]{36})$/, async ctx => {
        const [data, userId, challenge] = ctx.match;
        const user = ctx.from;
        const access = await resolveScope(env, ctx.botInfo.id + ":" + ctx.chat?.id);
        if (!access) return ctx.answerCbQuery(chinese(user.language_code) ? "验证已失效" : "Verification has expired.");
        const copy = await scopedSettings(env, access.owner, access.chat);
        if (String(user.id) !== userId) {
            return ctx.answerCbQuery(copy.onlyMember);
        }
        const msg = ctx.callbackQuery.message;
        const invalid = copy.unavailable;
        if (!msg || !("text" in msg) || msg.from?.id !== ctx.botInfo.id || msg.chat.type !== "supergroup") {
            return ctx.answerCbQuery(invalid);
        }
        const button = msg.reply_markup?.inline_keyboard[0]?.[0];
        if (!button || !("callback_data" in button) || button.callback_data !== data) return ctx.answerCbQuery(invalid);

        const session = new Verification(env.DB, ctx.telegram, msg.chat.id, user.id);
        if (!await session.restore(challenge, msg.message_id)) return ctx.answerCbQuery(invalid);
        const scope = ctx.botInfo.id + ":" + msg.chat.id;
        await audit(env.DB, { scope, sender: String(user.id), mid: msg.message_id, rev: ctx.update.update_id },
            "verification", { result: "verified" });
        await ctx.editMessageText(
            join(copy.verified.split("{user}"), mention(user.first_name, user)),
            { reply_markup: { inline_keyboard: [] } }
        ).catch(() => console.warn("Could not update verification message"));
        return ctx.answerCbQuery(copy.success);
    });
}
