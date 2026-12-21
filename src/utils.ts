import { createHmac } from "node:crypto";
import type { Bindings } from "./type";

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
