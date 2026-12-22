import type { Bindings } from "../type";
import { mask } from "../messages/store";
import type { Command, Catalog } from "./types";

function endpoint(value: string) {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, "");
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        url.hash ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ||
        /\.(localhost|local|internal|home|lan|arpa)$/i.test(host)
    )
        throw new Error("Expected a public HTTPS URL");
    return url;
}

function tokens(path: string) {
    if (!path.startsWith("$") || path.length > 256) throw new Error("Invalid JSONPath");
    const parts: (string | number)[] = [];
    let rest = path.slice(1);
    while (rest) {
        const match = /^(?:\.([\p{L}_][\p{L}\p{N}_]*)|\[(0|[1-9]\d*)\]|\['([^']*)'\]|\["([^"]*)"\])/u.exec(
            rest,
        );
        if (!match || parts.length >= 32) throw new Error("Invalid JSONPath");
        parts.push(match[2] === undefined ? (match[1] ?? match[3] ?? match[4]) : Number(match[2]));
        rest = rest.slice(match[0].length);
    }
    return parts;
}

export function validate(input: unknown): Command[] {
    if (!Array.isArray(input) || input.length > 99) throw new Error("Invalid list");
    const names = new Set(["start", "ping"]);
    return input.map((row: Command) => {
        const { command, description, enabled, url, method, passArgs = false, path = "", reply } = row;
        if (
            typeof command !== "string" ||
            !/^[a-z0-9_]{1,32}$/.test(command) ||
            names.has(command) ||
            typeof description !== "string" ||
            !description.trim() ||
            description.length > 256 ||
            typeof enabled !== "boolean" ||
            typeof passArgs !== "boolean" ||
            typeof url !== "string" ||
            url.length > 2048 ||
            typeof path !== "string" ||
            (method !== "GET" && method !== "POST") ||
            (reply !== "text" && reply !== "photo")
        )
            throw new Error("Invalid command");
        names.add(command);
        endpoint(url);
        if (path) tokens(path);
        return { command, description: description.trim(), enabled, url, method, passArgs, path, reply };
    });
}

export async function catalog(env: Bindings): Promise<Catalog> {
    const read = () => env.DB.prepare("SELECT value FROM settings WHERE id=2").first<string>("value");
    const saved = await read();
    if (saved) return JSON.parse(saved);
    const commands: Command[] = [];
    const defaults = { method: "GET", enabled: true, passArgs: false } as const;
    if (env.API_URL)
        commands.push({
            ...defaults,
            command: "awsl",
            description: "awsl 随机一图",
            url: env.API_URL.replace(/\/$/, "") + "/v2/random",
            path: "$",
            reply: "photo",
        });
    if (env.MOYU_URL)
        commands.push({
            ...defaults,
            command: "moyuban",
            description: "摸鱼办提醒",
            url: env.MOYU_URL,
            path: "",
            reply: "text",
        });
    const initial = { version: crypto.randomUUID(), commands };
    const created = await env.DB.prepare("INSERT OR IGNORE INTO settings(id,value) VALUES(2,?)")
        .bind(JSON.stringify(initial))
        .run();
    if (created.meta.changes) return initial;
    return JSON.parse((await read())!);
}

export function menu(commands: Command[]) {
    return [
        { command: "start", description: "开始使用" },
        ...commands.filter((c) => c.enabled).map(({ command, description }) => ({ command, description })),
    ];
}

export async function invoke(command: Command, payload: string) {
    const url = endpoint(command.url);
    const args = command.passArgs ? mask(payload.trim()) : "";
    const method = command.method;
    if (method === "GET" && args) url.searchParams.set("args", args);
    const response = await fetch(url, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        ...(method === "POST"
            ? {
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ command: command.command, args }),
              }
            : {}),
    });
    if (!response.ok || !response.body) throw new Error("Webhook failed");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 262144) {
            await reader.cancel();
            throw new Error("Response too large");
        }
        text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (command.path) {
        let data = JSON.parse(text);
        for (const key of tokens(command.path)) {
            if (!data || typeof data !== "object" || !Object.hasOwn(data, key)) throw new Error("No match");
            data = data[key];
        }
        if (!["string", "number", "boolean"].includes(typeof data)) throw new Error("Expected scalar");
        text = String(data);
    }
    if (!text.trim()) throw new Error("Empty response");
    return command.reply === "photo" ? endpoint(text.trim()).href : mask(text.trim()).slice(0, 4096);
}
