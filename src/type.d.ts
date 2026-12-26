import type { Group } from "../shared/groups";

export type WorkerEnv = {
    DB: D1Database;
    AGENT: DurableObjectNamespace<import("./agent").GroupAgent>;
    DISCORD_GATEWAY?: DurableObjectNamespace<import("./discord/gateway").DiscordGateway>;
    ADMIN_SECRET: string;
    ENCRYPTION_KEY: string;
    CF_ACCESS_TEAM_DOMAIN?: string;
    CF_ACCESS_AUD?: string;
};

export type Configuration = {
    telegram: string[];
    host: string;
    groups: Group[];
    discord: { id: string; token: string; publicKey: string; name: string };
    ai: import("../shared/ai").AIOptions & { url: string; model: string; key: string };
    github: string;
    push: { subject: string; keys: string };
};

export type Bindings = WorkerEnv & { config: Configuration; revision: string };
export type HonoCustomType = {
    Bindings: Bindings;
    Variables: { accessEmail?: string };
};
