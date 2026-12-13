import type { Context } from "hono";
import { createHmac } from "node:crypto";
import type { HonoCustomType } from "./type";

export const webhookSecret = (token: string) =>
    createHmac("sha256", token).update("telegram-webhook").digest("hex");

export const includesChat = (ids: string | undefined, chatId: number) =>
    ids?.split(",").some(id => id.trim() === String(chatId)) ?? false;

export const getTelegramTokens = (c: Context<HonoCustomType>): string[] => {
    const tokens = c.env.TELEGRAM_BOT_TOKENS;
    if (!tokens) return [];
    return (Array.isArray(tokens) ? tokens : tokens.split(",")).map(token => token.trim()).filter(Boolean);
};
