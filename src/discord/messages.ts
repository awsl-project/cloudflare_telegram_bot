import { discordId, discordMessageKey } from "../../shared/groups";
import type { AITrace } from "../ai";
import { audit } from "../audit";
import type { Review } from "../admin/moderation";
import { discordChannels } from "../groups";
import { rememberMembers } from "../messages/actor";
import { mask, record } from "../messages/store";
import { classify, report } from "../moderation";
import { settings } from "../settings";
import type { Bindings } from "../type";
import { discord } from "./commands";

type Message = {
    id: string;
    ids?: string[];
    channel_id: string;
    guild_id: string;
    author?: { id: string; bot?: boolean; global_name?: string; username?: string };
    webhook_id?: string;
    content?: string;
    timestamp: string;
    edited_timestamp?: string;
};

const revision = (m: Message) => Date.parse(m.edited_timestamp || m.timestamp);

async function markDeleted(db: D1Database, scope: string, ids: string[]) {
    const keys = JSON.stringify(ids.filter((id) => discordId.test(id)).map(discordMessageKey));
    await db.batch([
        db
            .prepare(
                `UPDATE messages SET deleted_at=unixepoch() WHERE scope=?
          AND mid IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL`,
            )
            .bind(scope, keys),
        db
            .prepare(
                `UPDATE reviews SET status='deleted',modified=unixepoch() WHERE scope=?
          AND mid IN (SELECT value FROM json_each(?)) AND status IN ('pending','deleting')`,
            )
            .bind(scope, keys),
    ]);
}

export async function ingest(env: Bindings, type: string, event: Message) {
    const channel = discordChannels(env).find((c) => c.id === event.guild_id + ":" + event.channel_id);
    if (!channel || !(channel.keep || channel.moderate)) return;
    const scope = "discord:" + channel.id;
    if (type === "MESSAGE_DELETE_BULK") return markDeleted(env.DB, scope, event.ids ?? []);
    if (!discordId.test(event.id)) return;
    if (type === "MESSAGE_DELETE") return markDeleted(env.DB, scope, [event.id]);
    if (event.webhook_id || event.author?.bot || typeof event.content !== "string") return;
    let m = event;
    if (type === "MESSAGE_UPDATE" && (!event.author || !event.timestamp)) {
        const response = await discord(env, `/channels/${event.channel_id}/messages/${event.id}`);
        if (!response.ok) return;
        m = await response.json<Message>();
    }
    if (
        !m.author ||
        m.author.bot ||
        m.webhook_id ||
        typeof m.content !== "string" ||
        !Number.isFinite(revision(m))
    )
        return;
    const input = {
        scope,
        mid: discordMessageKey(m.id),
        rev: revision(m),
        sent: Math.floor(Date.parse(m.timestamp) / 1000),
        title: event.channel_id,
        sender: m.author.id,
        body: mask(m.content),
        topic: null,
        reply: null,
    };
    if (!(await record(env.DB, input, channel.keep))) return;
    const actor = { id: m.author.id, name: m.author.global_name, username: m.author.username };
    await rememberMembers(env, scope, actor).catch(() => console.warn("Member update failed"));
    await audit(env.DB, input, "message", { moderate: channel.moderate, edited: type === "MESSAGE_UPDATE" });
    if (!channel.moderate || !input.body.trim()) return;
    const config = await settings(env.DB);
    const trace: AITrace = { model: env.config.ai.model };
    const decision = await classify(env, input.body, config, input.scope, trace).catch(async (error) => {
        await audit(env.DB, input, "ai", { ...trace, result: "classification_failed" });
        throw error;
    });
    if (trace.rateLimitCount)
        await audit(env.DB, input, "ai", { ...trace, result: "classified", kind: decision.kind, confidence: decision.confidence });
    if ((decision.kind === "ad" || decision.kind === "scam") && decision.confidence >= config.adThreshold / 100)
        await report(env, { ...input, actor }, decision);
}

export async function removeDiscord(env: Bindings, review: Review<string>, version?: string, ban?: boolean) {
    if (version || ban) return 403;
    const channel = discordChannels(env).find((c) => review.scope === "discord:" + c.id && c.moderate);
    if (!channel || !/^d\d{20}$/.test(review.mid)) return 403;
    const id = review.mid.slice(1).replace(/^0+/, "");
    const path = `/channels/${channel.id.split(":")[1]}/messages/${id}`;
    const response = await discord(env, path);
    if (response.status === 403) return 403;
    if (!response.ok) return 502;
    const message = await response.json<Message>();
    if (
        !message.author ||
        message.author.id !== review.sender ||
        message.id !== id ||
        revision(message) !== review.rev
    )
        return 409;
    const deleted = await discord(env, path, "DELETE");
    if (deleted.status === 403) return 403;
    if (deleted.status !== 204) return 502;
    await markDeleted(env.DB, review.scope, [id]);
    return 200;
}
