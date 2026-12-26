import { rememberMembers, telegramActor } from "./actor";
import { audit } from "../audit";
import type { Telegraf } from "telegraf";
import type { Bindings } from "../type";
import { resolveScope } from "../profiles";
import { mask, record, topicKey } from "./store";

export function registerMessages(bot: Telegraf, env: Bindings) {
    bot.on(["message", "edited_message"], async (ctx, next) => {
        const m = ctx.message ?? ctx.editedMessage;
        if (
            !m ||
            !["group", "supergroup"].includes(m.chat.type) ||
            !m.from ||
            (m.from.is_bot && !m.sender_chat)
        )
            return next();
        const chat = String(m.chat.id);
        const scope = ctx.botInfo.id + ":" + chat;
        const access = await resolveScope(env, scope);
        if (!access) return next();
        const { keep, moderate, auto, ai } = access;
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
                    e.type === "mention" &&
                    text.slice(e.offset, e.offset + e.length).toLowerCase() === username,
            );
        const links =
            entities
                ?.flatMap((e) =>
                    e.type === "text_link" && URL.canParse(e.url) ? [new URL(e.url).hostname] : [],
                )
                .slice(0, 4) ?? [];
        const body = mask(text + (links.length ? "\n[" + links.join(", ") + "]" : ""));
        const input = {
            scope,
            mid: m.message_id,
            rev: ctx.update.update_id,
            sent: m.date,
            title: "title" in m.chat ? m.chat.title : chat,
            sender: String((m.sender_chat ?? m.from).id),
            body,
            reply: "reply_to_message" in m ? (m.reply_to_message?.message_id ?? null) : null,
            topic: m.is_topic_message ? (m.message_thread_id ?? null) : null,
        };
        const automatic = auto && !ctx.editedMessage && !text.startsWith("/");
        const enqueue = moderate || mention || automatic;
        if (!keep && !enqueue && !ctx.editedMessage) return next();
        const fresh = await record(env.DB, input, keep);
        if (fresh) {
            const actor = telegramActor(m.sender_chat ?? m.from);
            await rememberMembers(env, scope, actor).catch(() => console.warn("Member update failed"));
            const info = { topic: input.topic, mention, moderate, automatic, edited: !!ctx.editedMessage };
            let result = "stored";
            try {
                if (body && enqueue) {
                    result = "enqueue_failed";
                    await env.AGENT.getByName(topicKey(scope, input.topic)).enqueue({
                        ...input,
                        locale:m.from.language_code,
                        mention, automatic, moderate,
                        actor: moderate ? actor : undefined,
                        userId: moderate && !m.sender_chat ? m.from.id : undefined,
                        received: Date.now(),
                    });
                    result = "queued";
                }
            } finally {
                await audit(env.DB, input, "message", { ...info, result }, ctx.editedMessage?.edit_date ?? m.date);
            }
        }
        if (mention || ctx.editedMessage) return;
        return next();
    });
}
