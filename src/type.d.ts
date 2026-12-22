export type Bindings = {
    DB: D1Database;
    AGENT: DurableObjectNamespace<import("./agent").GroupAgent>;
    CONTEXT_CHAT_IDS?: string;
    MODERATION_CHAT_IDS?: string;
    AI_CHAT_IDS?: string;
    AUTO_REPLY_CHAT_IDS?: string;
    GITHUB_TOKEN?: string;
    VAPID_KEYS?: string;
    VAPID_SUBJECT?: string;
    // bindings
    API_URL?: string;
    MOYU_URL?: string;
    BOT_NAME: string;
    OPENAI_API_URL: string;
    OPENAI_MODEL: string | undefined;
    // tokens
    TELEGRAM_BOT_TOKENS: string;
    OPENAI_API_KEY: string;
    ADMIN_SECRET: string;
    GREET_CHAT_IDS: string | undefined;
    VERIFY_CHAT_IDS?: string;
};

type HonoCustomType = {
    Bindings: Bindings;
};
