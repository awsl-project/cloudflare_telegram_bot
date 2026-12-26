import { DurableObject } from "cloudflare:workers";
import { runtime } from "../config";
import type { WorkerEnv } from "../type";
import { discordChannels } from "../groups";
import { respond } from "./commands";
import { ingest } from "./messages";

export class DiscordGateway extends DurableObject<WorkerEnv> {
    private socket?: WebSocket;
    private session?: { id: string; url: string };
    private sequence: number | null = null;
    private ready = false;

    async startGateway(reset = false) {
        if (reset) {
            const old = this.socket;
            this.socket = undefined;
            this.session = undefined;
            this.ready = false;
            this.sequence = null;
            if (old?.readyState === 1) old.close(1000);
        }
        const env = await runtime(this.env);
        if (this.socket) return this.ready ? "connected" : "connecting";
        const token = env.config.discord.token;
        const channels = discordChannels(env);
        if (!token || !channels.length || !env.config.discord.id) return "disabled";
        const listen = channels.some((c) => c.moderate || c.keep);
        if (!listen && env.config.discord.publicKey) return "webhook";
        const ws = new WebSocket((this.session?.url ?? "wss://gateway.discord.gg") + "/?v=10&encoding=json");
        this.socket = ws;
        let timer: ReturnType<typeof setTimeout>;
        let awaiting = false;
        const reconnect = (code = 0) => {
            if (ws !== this.socket) return;
            clearTimeout(timer);
            this.socket = undefined;
            this.ready = false;
            if ([4004, 4007, 4009, 4010, 4011, 4012, 4013, 4014].includes(code)) this.session = undefined;
            if (ws.readyState === 1) ws.close(4000, "Reconnect");
            const invalid = code === 4004 || code >= 4010;
            if (invalid) console.warn("Discord Gateway configuration rejected", code);
            this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + (invalid ? 900000 : 7000)));
        };
        const send = (op: number, d: unknown) => ws.send(JSON.stringify({ op, d }));
        const heartbeat = (interval: number) => {
            if (ws !== this.socket) return;
            if (awaiting || ws.readyState !== 1) return reconnect();
            send(1, this.sequence);
            awaiting = true;
            timer = setTimeout(() => heartbeat(interval), interval);
        };
        timer = setTimeout(reconnect, 20000);
        ws.addEventListener("close", (e) => reconnect(e.code));
        ws.addEventListener("error", () => reconnect());
        ws.addEventListener("message", (e) => {
            if (ws !== this.socket || typeof e.data !== "string") return;
            const { op, t, s, d } = JSON.parse(e.data);
            if (s != null) this.sequence = s;
            if (op === 10) {
                clearTimeout(timer);
                timer = setTimeout(
                    () => heartbeat(d.heartbeat_interval),
                    Math.random() * d.heartbeat_interval,
                );
                if (this.session) return send(6, { token, session_id: this.session.id, seq: this.sequence });
                return send(2, {
                    token,
                    intents: listen ? (1 << 9) | (1 << 15) : 0,
                    properties: { os: "linux", browser: "worker", device: "worker" },
                });
            }
            if (op === 11) {
                awaiting = false;
                return;
            }
            if (op === 1) return send(1, this.sequence);
            if (op === 7) return reconnect();
            if (op === 9) {
                if (!d) this.session = undefined;
                return reconnect();
            }
            if (op !== 0) return;
            if (t === "READY") {
                if (d.application.id !== env.config.discord.id) return reconnect(4004);
                this.session = { id: d.session_id, url: d.resume_gateway_url };
                this.ready = true;
            }
            if (t === "RESUMED") this.ready = true;
            if (!this.session) return;
            if (t === "INTERACTION_CREATE" && d.type === 2)
                this.ctx.waitUntil(
                    runtime(this.env)
                        .then((current) => respond(current, d, true))
                        .catch(() => console.warn("Discord command failed")),
                );
            if (["MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE", "MESSAGE_DELETE_BULK"].includes(t))
                this.ctx.waitUntil(
                    runtime(this.env)
                        .then((current) => ingest(current, t, d))
                        .catch(() => console.warn("Discord message processing failed")),
                );
        });
        await this.ctx.storage.setAlarm(Date.now() + 120000);
        return "connecting";
    }

    async alarm() {
        if (!this.socket) {
            await this.startGateway();
            return;
        }
        await this.ctx.storage.setAlarm(Date.now() + 120000);
    }
}
