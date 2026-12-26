export type Bindings = {
    DB: D1Database;
    AGENT: DurableObjectNamespace<import("./agent").GroupAgent>;
    DISCORD_GATEWAY?: DurableObjectNamespace<import("./discord/gateway").DiscordGateway>;
    DISCORD_CHANNELS?: string;
    DISCORD_MODERATION_CHANNELS?: string;
    DISCORD_CONTEXT_CHANNELS?: string;
    DISCORD_APPLICATION_ID?: string;
    DISCORD_BOT_TOKEN?: string;
    DISCORD_PUBLIC_KEY?: string;
    CONTEXT_CHAT_IDS?: string;
    MODERATION_CHAT_IDS?: string;
    AI_CHAT_IDS?: string;
    AUTO_REPLY_CHAT_IDS?: string;
    GITHUB_TOKEN?: string;
    VAPID_KEYS?: string;
    VAPID_SUBJECT?: string;
    // bindings
    BOT_NAME: string;
    OPENAI_API_URL: string;
    OPENAI_MODEL: string | undefined;
    // tokens
    TELEGRAM_BOT_TOKENS: string;
    TELEGRAM_WEBHOOK_HOST?: string;
    OPENAI_API_KEY: string;
    ADMIN_SECRET: string;
    CF_ACCESS_TEAM_DOMAIN?: string;
    CF_ACCESS_AUD?: string;
    GREET_CHAT_IDS: string | undefined;
    VERIFY_CHAT_IDS?: string;
};

type HonoCustomType = {
    Bindings: Bindings;
    Variables: { accessEmail?: string };
};
