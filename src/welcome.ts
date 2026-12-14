import { Markup, type Telegraf } from "telegraf";
import { message } from "telegraf/filters";
import { fmt, join, mention } from "telegraf/format";
import type { ChatMember } from "telegraf/types";
import type { Bindings } from "./type";
import { chatIds } from "./utils";
import { isMuted, Verification } from "./verification";

function absent(member: ChatMember) {
    return member.status === "left" || member.status === "kicked" ||
        (member.status === "restricted" && !member.is_member);
}

export function registerWelcome(bot: Telegraf, env: Bindings) {
    const verify = chatIds(env.VERIFY_CHAT_IDS);
    const greet = chatIds(env.GREET_CHAT_IDS);

    bot.on(message("new_chat_members"), ctx => {
        const chat = ctx.chat;
        if (chat.type === "supergroup" && verify.has(String(chat.id))) return;
        if (!greet.has(String(chat.id))) return;
        const members = ctx.message.new_chat_members.filter(user => !user.is_bot);
        if (!members.length) return;
        const users = join(members.map(user => mention(user.first_name, user)), ", ");
        return ctx.reply(fmt`👋 Welcome, ${users}!\n\n欢迎加入本群！`);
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
        if (!verify.has(String(chat.id))) return;
        if (current.status !== "member" && (current.status !== "restricted" || current.until_date !== 0)) return;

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
                return;
            }
            muted = true;
            const sent = await ctx.reply(
                fmt`👋 Welcome, ${mention(user.first_name, user)}! Tap Verify to start chatting.\n\n欢迎加入本群！请点击下方按钮验证后发言。`,
                Markup.inlineKeyboard([Markup.button.callback("✅ Verify / 点击验证", `verify:${user.id}:${challenge}`)])
            );
            await session.transition(challenge, "joining", "pending", sent.message_id);
        } catch (error) {
            if (muted) await session.restore(challenge, null);
            else await session.transition(challenge, "joining", resuming ? "retry_muted" : "retry");
            throw error;
        }
    });

    bot.action(/^verify:(\d+):([a-f0-9-]{36})$/, async ctx => {
        const [data, userId, challenge] = ctx.match;
        const user = ctx.from;
        if (String(user.id) !== userId) {
            return ctx.answerCbQuery("Only the new member can verify.\n仅限该新成员本人验证。");
        }
        const msg = ctx.callbackQuery.message;
        const invalid = "Verification unavailable. Contact an admin.\n验证不可用，请联系管理员。";
        if (!msg || !("text" in msg) || msg.from?.id !== ctx.botInfo.id || msg.chat.type !== "supergroup") {
            return ctx.answerCbQuery(invalid);
        }
        const button = msg.reply_markup?.inline_keyboard[0]?.[0];
        if (!button || !("callback_data" in button) || button.callback_data !== data) return ctx.answerCbQuery(invalid);

        const session = new Verification(env.DB, ctx.telegram, msg.chat.id, user.id);
        if (!await session.restore(challenge, msg.message_id)) return ctx.answerCbQuery(invalid);
        await ctx.editMessageText(
            fmt`✅ Welcome, ${mention(user.first_name, user)}! Verification successful.\n\n验证成功，欢迎加入本群！`,
            { reply_markup: { inline_keyboard: [] } }
        ).catch(() => console.warn("Could not update verification message"));
        return ctx.answerCbQuery("Verified! / 验证成功！");
    });
}
