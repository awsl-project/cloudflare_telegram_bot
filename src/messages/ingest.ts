import type { Telegraf } from "telegraf";
import type { Bindings } from "../type";
import { chatIds } from "../utils";
import { candidates } from "../moderation";
import { mask, record, sender } from "./store";

export function registerMessages(bot: Telegraf, env: Bindings) {
    bot.on(["message", "edited_message"], async (ctx, next) => {
        const m = ctx.message ?? ctx.editedMessage;
        if (!m || !["group", "supergroup"].includes(m.chat.type) || !m.from || m.from.is_bot) return next();
        const chat = String(m.chat.id);
        const keep = chatIds(env.CONTEXT_CHAT_IDS).has(chat);
        const moderate = chatIds(env.MODERATION_CHAT_IDS).has(chat);
        const auto = chatIds(env.AUTO_REPLY_CHAT_IDS).has(chat);
        const ai = chatIds(env.AI_CHAT_IDS).has(chat);
        if (!keep && !moderate && !auto && !ai) return next();
        const text = "text" in m ? m.text : "caption" in m ? (m.caption ?? "") : "";
        const entities = "entities" in m ? m.entities : "caption_entities" in m ? m.caption_entities : [];
        if (!text && !ctx.editedMessage) return next();
        const username = "@" + ctx.botInfo.username.toLowerCase();
        const mention =
            ai &&
            !ctx.editedMessage &&
            !!entities?.some(
                (e) =>
                    e.type === "mention" && text.slice(e.offset, e.offset + e.length).toLowerCase() === username,
            );
        const scope = ctx.botInfo.id + ":" + chat;
        const links =
            entities
                ?.flatMap((e) => (e.type === "text_link" && URL.canParse(e.url) ? [new URL(e.url).hostname] : []))
                .slice(0, 4) ?? [];
        const body = mask(text + (links.length ? "\n[" + links.join(", ") + "]" : ""));
        const input = {
            scope,
            mid: m.message_id,
            rev: ctx.update.update_id,
            sent: m.date,
            title: "title" in m.chat ? m.chat.title : chat,
            sender: sender(env, scope, m.from.id),
            body,
            reply: "reply_to_message" in m ? (m.reply_to_message?.message_id ?? null) : null,
            topic: m.is_topic_message ? (m.message_thread_id ?? null) : null,
        };
        const flags = candidates(body.replaceAll(new RegExp(username, "gi"), ""));
        const automatic = auto && !ctx.editedMessage && flags.question && !text.startsWith("/");
        const suspicious =
            moderate && (flags.ad || !!entities?.some((e) => e.type === "text_link" || e.type === "url"));
        if (!keep && !suspicious && !mention && !automatic && !ctx.editedMessage) return next();
        const fresh = await record(env.DB, input, keep);
        if (fresh && body && (mention || automatic || suspicious)) {
            await env.AGENT.getByName(scope).enqueue({
                ...input,
                mention,
                automatic,
                moderate: suspicious,
                received: Date.now(),
            });
        }
        if (mention || ctx.editedMessage) return;
        return next();
    });
}
