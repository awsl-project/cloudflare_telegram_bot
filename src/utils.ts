import { createHmac } from "node:crypto";
import type { Bindings } from "./type";

export const telegramPrefix = "/webhook/telegram/";
export const webhookPath = (token: string) =>
    telegramPrefix + createHmac("sha256", token).update("webhook-path").digest("hex").slice(0, 32);

export const webhookSecret = (token: string) =>
    createHmac("sha256", token).update("telegram-webhook").digest("hex");

export const chatIds = (ids?: string) =>
    new Set(
        ids
            ?.split(",")
            .map((id) => id.trim())
            .filter(Boolean),
    );

export function getTelegramTokens(env: Bindings) {
    const tokens = env.TELEGRAM_BOT_TOKENS;
    if (!tokens) return [];
    return (Array.isArray(tokens) ? tokens : tokens.split(",")).map((token) => token.trim()).filter(Boolean);
}

export const modelId = (env: Bindings) => env.OPENAI_MODEL || "gpt-4o-mini";

export function groupAccess(env: Bindings, chat: string) {
    return {
        keep: chatIds(env.CONTEXT_CHAT_IDS).has(chat),
        moderate: chatIds(env.MODERATION_CHAT_IDS).has(chat),
        auto: chatIds(env.AUTO_REPLY_CHAT_IDS).has(chat),
        ai: chatIds(env.AI_CHAT_IDS).has(chat),
    };
}

export function resolveScope(env: Bindings, scope: string) {
    const [bot, chat] = scope.split(":");
    const token = getTelegramTokens(env).find((t) => t.startsWith(bot + ":"));
    if (!token) return null;
    return { token, bot, chat, ...groupAccess(env, chat) };
}
