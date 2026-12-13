import type { Context } from "hono";
import { createHmac } from "node:crypto";
import type { Bindings, HonoCustomType } from "./type";

export const webhookSecret = (token: string) =>
    createHmac("sha256", token).update("telegram-webhook").digest("hex");

export const chatIds = (ids?: string) =>
    new Set(ids?.split(",").map(id => id.trim()).filter(Boolean));

export function verificationChats(env: Bindings) {
    const ids = env.VERIFY_CHAT_IDS?.trim();
    return chatIds(ids === "GREET_CHAT_IDS" ? env.GREET_CHAT_IDS : ids);
}

export const getTelegramTokens = (c: Context<HonoCustomType>): string[] => {
    const tokens = c.env.TELEGRAM_BOT_TOKENS;
    if (!tokens) return [];
    return (Array.isArray(tokens) ? tokens : tokens.split(",")).map(token => token.trim()).filter(Boolean);
};
