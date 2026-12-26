import { createHmac } from "node:crypto";
import type { Bindings } from "./type";

export const telegramPrefix = "/webhook/telegram/";
export const webhookPath = (token: string) =>
    telegramPrefix + createHmac("sha256", token).update("webhook-path").digest("hex").slice(0, 32);

export const webhookSecret = (token: string) =>
    createHmac("sha256", token).update("telegram-webhook").digest("hex");

export const getTelegramTokens = (env: Bindings) => env.config.telegram;
export const modelId = (env: Bindings) => env.config.ai.model;
