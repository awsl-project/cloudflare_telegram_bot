import { DurableObject } from "cloudflare:workers";
import { Telegram } from "telegraf";
import type { Bindings } from "../type";
import { resolveScope } from "../utils";
import { settings } from "../database";
import { history, mask, record, type Incoming } from "../messages/store";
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
        const recent = keep ? await history(env.DB, m.scope, m.mid, 20) : [];
        if (moderate || auto) {
            const result = await classify(env, m.body, recent).catch(() => classify(env, m.body, recent));
            if (result.kind === "ad" || result.kind === "scam") {
                if (moderate && result.confidence >= 0.8) await report(env, m, result);
                return;
            }
            if (!mention && (result.kind !== "question" || result.confidence < 0.9)) return;
        }
        if (!mention && !auto) return;
        const store = this.ctx.storage;
        const config = await settings(env.DB);
        if (!mention && ((await store.get<number>("lastReply")) ?? 0) + config.cooldown * 1000 > Date.now())
            return;
        if (!(await store.get("expires")))
            await store.put("expires", Date.now() + (config.days || 30) * 86400000);
        const last = (await store.get<number>("cursor")) ?? 0;
        const prompt = JSON.stringify({
            mode: mention ? "mention" : "automatic",
            time: new Date().toISOString(),
            recent: recent.filter((x) => x.mid > last && x.sender !== "Bot"),
            question: { sender: m.sender, mid: m.mid, reply: m.reply, topic: m.topic, text: m.body },
        });
        const api = new Telegram(token);
        let reply: string;
        try {
            reply = mask(await answer(env, store, m.scope, m.mid, keep, prompt))
                .trim()
                .slice(0, 4000);
        } catch {
            console.warn("Pi session failed");
            if (!mention) return;
            reply = "AI 暂时不可用，请稍后重试。";
        }
        if (!reply || reply === "[SKIP]" || !(await this.current(m))) return;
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
