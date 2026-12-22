import { DurableObject } from "cloudflare:workers";
import { Telegram } from "telegraf";
import type { Bindings } from "../type";
import { resolveScope } from "../utils";
import { settings } from "../settings";
import { record, type Incoming } from "../messages/store";
import { answer } from "./session";
import { classify, report } from "../moderation";

export type Job = Incoming & {
    received: number;
    userId?: number;
    mention: boolean;
    moderate: boolean;
    automatic: boolean;
};

export class GroupAgent extends DurableObject<Bindings> {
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

    async evictThrough(mid: number) {
        await this.ctx.blockConcurrencyWhile(async () => {
            const store = this.ctx.storage;
            const first = await store.get<number>("first");
            if (first === undefined || first > mid) return;
            if ((await store.list({ prefix: "job:", limit: 1 })).size) {
                await store.put("reset", true);
                return;
            }
            await store.deleteAll();
        });
    }

    async alarm() {
        const store = this.ctx.storage;
        const [item] = await store.list<Job>({ prefix: "job:", limit: 1 });
        if (item) {
            const [key, job] = item;
            try {
                if (job.received > Date.now() - 900000) await this.process(job);
            } catch {
                console.warn("Group job failed");
            }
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

    private async process(m: Job) {
        const env = this.env;
        const access = resolveScope(env, m.scope);
        if (!access || !(await this.current(m))) return;
        const { token, chat, keep } = access;
        const mention = m.mention && access.ai;
        const auto = m.automatic && access.auto;
        const moderate = m.moderate && access.moderate;
        if (!mention && !auto && !moderate) return;
        const config = await settings(env.DB);
        if (moderate || auto) {
            const result = await classify(env, m.body, config).catch(() => null);
            if (!result) {
                console.warn("Message classification failed");
                if (mention && (await this.current(m)))
                    await new Telegram(token).sendMessage(Number(chat), "AI 暂时不可用，请稍后重试。", {
                        reply_parameters: { message_id: m.mid },
                        message_thread_id: m.topic ?? undefined,
                    });
                return;
            }
            if (result.kind === "ad" || result.kind === "scam") {
                if (moderate && result.confidence >= config.adThreshold / 100) await report(env, m, result);
                return;
            }
            if (!mention && (result.kind !== "question" || result.confidence < config.replyThreshold / 100))
                return;
        }
        if (!mention && !auto) return;
        const store = this.ctx.storage;
        if (!mention && ((await store.get<number>("lastReply")) ?? 0) + config.cooldown * 1000 > Date.now())
            return;
        const persist = keep && !(await store.get("reset"));
        const api = new Telegram(token);
        let reply: string;
        try {
            reply = await answer(env, m, config, mention, keep, persist ? store : undefined);
        } catch {
            console.warn("Pi session failed");
            if (!mention) return;
            reply = "AI 暂时不可用，请稍后重试。";
        }
        if (!reply || reply === "[SKIP]") {
            if (!mention) return;
            reply = "Could you clarify your question? / 请补充一下问题细节。";
        }
        if (!(await this.current(m))) return;
        const message = await api.sendMessage(Number(chat), reply, {
            reply_parameters: { message_id: m.mid },
            message_thread_id: m.topic ?? undefined,
            link_preview_options: { is_disabled: true },
        });
        await store.put({ cursor: m.mid, lastReply: Date.now() });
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
    }
}
