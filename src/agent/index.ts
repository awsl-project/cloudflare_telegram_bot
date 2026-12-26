import { chinese } from "../language";
import type { Actor } from "../../shared/admin";
import type { AITrace } from "../ai";
import { audit } from "../audit";
import { DurableObject } from "cloudflare:workers";
import { Telegram } from "telegraf";
import { runtime } from "../config";
import { groupKey } from "../../shared/groups";
import { settings } from "../settings";
import type { WorkerEnv, Bindings } from "../type";
import { modelId } from "../utils";
import { resolveScope, scopedSettings } from "../profiles";
import { record, type Incoming } from "../messages/store";
import { answer } from "./session";
import { classify, report } from "../moderation";

export type Job = Incoming & {
    received: number;
    userId?: number;
    locale?: string;
    actor?: Actor;
    mention: boolean;
    moderate: boolean;
    automatic: boolean;
};

export class GroupAgent extends DurableObject<WorkerEnv> {
    private pendingAsk?: Promise<void>;

    async ask(message: Incoming<string>) {
        const turn = (this.pendingAsk ?? Promise.resolve()).then(async () => {
            const env = await runtime(this.env);
            const channel = env.config.groups.find((g) => g.platform === "discord" && groupKey(g) === message.scope);
            if (!channel?.flags[0] || !channel.flags[2]) throw new Error("Channel disabled");
            const config = await settings(env.DB);
            const store = this.ctx.storage;
            const expiry = await store.get<number>("expires");
            if (expiry && expiry <= Date.now()) await store.deleteAll();
            if (!expiry || expiry <= Date.now()) {
                const expires = Date.now() + (config.days || 30) * 86400000;
                await store.put("expires", expires);
                await store.setAlarm(expires);
            }
            return answer(env, message, config, true, channel.flags[1], store);
        });
        this.pendingAsk = turn.then(() => {}, () => {});
        return turn;
    }

    async enqueue(m: Job) {
        const key = "job:" + String(m.mid).padStart(16, "0");
        const store = this.ctx.storage;
        await store.transaction(async (tx) => {
            const old = await tx.get<Job>(key);
            if (old && old.rev >= m.rev) return;
            await tx.put(key, m);
            const alarm = await tx.getAlarm();
            if (!alarm || alarm > Date.now() + 3000) await tx.setAlarm(Date.now() + (m.mention ? 10 : 1500));
        });
    }

    async evictThrough(mid: number | string) {
        if (this.pendingAsk) await this.pendingAsk;
        await this.ctx.blockConcurrencyWhile(async () => {
            const store = this.ctx.storage;
            const first = await store.get<number | string>("first");
            if (first === undefined || first > mid) return;
            if ((await store.list({ prefix: "job:", limit: 1 })).size) {
                await store.put("reset", true);
                return;
            }
            await store.deleteAll();
        });
    }

    async alarm() {
        if (this.pendingAsk) await this.pendingAsk;
        const store = this.ctx.storage;
        const [item] = await store.list<Job>({ prefix: "job:", limit: 1 });
        if (item) {
            const [key, job] = item;
            const env = await runtime(this.env);
            const trace: AITrace = { topic: job.topic, model: modelId(env) };
            let result = "failed";
            try {
                result = job.received > Date.now() - 900000 ? await this.process(env, job, trace) : "expired";
            } catch {
                console.warn("Group job failed");
            }
            await audit(this.env.DB, job, "ai", { ...trace, result, elapsedMs: Date.now() - job.received });
            await store.transaction(async (tx) => {
                if ((await tx.get<Job>(key))?.rev === job.rev) await tx.delete(key);
            });
        }
        await this.ctx.blockConcurrencyWhile(async () => {
            if ((await store.list({ prefix: "job:", limit: 1 })).size) return store.setAlarm(Date.now() + 10);
            if (await store.get("reset")) return store.deleteAll();
            const expiry = await store.get<number>("expires");
            if (expiry && expiry <= Date.now()) return store.deleteAll();
            if (expiry) await store.setAlarm(expiry);
        });
    }

    private current(m: Job) {
        return this.env.DB.prepare(
            "SELECT 1 FROM messages WHERE scope=? AND mid=? AND rev=? AND deleted_at IS NULL",
        )
            .bind(m.scope, m.mid, m.rev)
            .first();
    }

    private async process(env: Bindings, m: Job, trace: AITrace) {
        const access = await resolveScope(env, m.scope);
        if (!access) return "disabled";
        if (!(await this.current(m))) return "superseded";
        const { token, chat, keep } = access;
        const mention = m.mention && access.ai;
        const auto = m.automatic && access.auto;
        const moderate = m.moderate && access.moderate;
        if (!mention && !auto && !moderate) return "disabled";
        const config = await scopedSettings(env, access.owner, access.chat);
        if (moderate || auto) {
            const result = await classify(env, m.body, config, m.scope, trace).catch(() => null);
            if (!result) {
                console.warn("Message classification failed");
                if (mention && (await this.current(m))) {
                    trace.stage = "send";
                    trace.fallback = "classification_failed";
                    const sent = await new Telegram(token).sendMessage(Number(chat), chinese(m.locale) ? "AI 暂时不可用，请稍后重试。" : "AI is unavailable. Please try again later.", {
                        reply_parameters: { message_id: m.mid },
                        message_thread_id: m.topic ?? undefined,
                    });
                    trace.replyMid = sent.message_id;
                    delete trace.stage;
                }
                return "classification_failed";
            }
            trace.kind = result.kind;
            trace.confidence = result.confidence;
            if (result.kind === "ad" || result.kind === "scam") {
                if (!moderate) return "moderation_disabled";
                trace.threshold = config.adThreshold;
                if (result.confidence < config.adThreshold / 100) return "below_ad_threshold";
                trace.stage = "review";
                const pushes = await report(env, m, result);
                delete trace.stage;
                if (pushes === null) return "superseded";
                trace.pushes = pushes;
                if (m.userId) {
                    const [bot, group] = m.scope.split(":").map(Number);
                    try {
                        const state = await env.DB.prepare(
                            "SELECT status,updated_at FROM verifications WHERE bot_id=? AND chat_id=? AND user_id=?",
                        ).bind(bot, group, m.userId).first<{ status: string; updated_at: number }>();
                        trace.verification = state?.status ?? "missing";
                        trace.verificationUpdatedAt = state?.updated_at ?? null;
                    } catch {
                        trace.verification = "unavailable";
                    }
                }
                return "review_created";
            }
            if (!mention && result.kind !== "question") return "not_question";
            if (!mention) {
                trace.threshold = config.replyThreshold;
                if (result.confidence < config.replyThreshold / 100) return "below_reply_threshold";
            }
        }
        if (!mention && !auto) return "reply_disabled";
        const store = this.ctx.storage;
        if (!mention && ((await store.get<number>("lastReply")) ?? 0) + config.cooldown * 1000 > Date.now())
            return "cooldown";
        const persist = keep && !(await store.get("reset"));
        const api = new Telegram(token);
        let reply: string;
        try {
            reply = await answer(env, m, config, mention, keep, persist ? store : undefined, trace);
        } catch {
            console.warn("Pi session failed");
            if (!mention) return "answer_failed";
            trace.fallback = "answer_failed";
            reply = chinese(m.locale) ? "AI 暂时不可用，请稍后重试。" : "AI is unavailable. Please try again later.";
        }
        if (!reply) {
            if (!mention) return "skipped";
            trace.fallback = "clarification";
            reply = chinese(m.locale) ? "请补充一下问题细节。" : "Could you clarify your question?";
        }
        if (!(await this.current(m))) return "superseded";
        trace.stage = "send";
        const message = await api.sendMessage(Number(chat), reply, {
            reply_parameters: { message_id: m.mid },
            message_thread_id: m.topic ?? undefined,
            link_preview_options: { is_disabled: true },
        });
        trace.replyMid = message.message_id;
        trace.stage = "record";
        await store.put("lastReply", Date.now());
        if (keep)
            await record(
                env.DB,
                {
                    ...m,
                    mid: message.message_id,
                    rev: 0,
                    sent: message.date,
                    reply: m.mid,
                    sender: "Bot",
                    body: reply,
                },
                true,
            );
        delete trace.stage;
        return "sent";
    }
}
