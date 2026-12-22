import { commandName, maxCommands, reserved, type Command, type Catalog } from "../../shared/commands";
import type { Bindings } from "../type";
import { endpoint, tokens } from "./webhook";

export function validate(input: unknown): Command[] {
    if (!Array.isArray(input) || input.length > maxCommands) throw new Error("Invalid list");
    const names = new Set(reserved);
    return input.map((row: Command) => {
        const { command, description, enabled, url, method, passArgs = false, path = "", reply } = row;
        if (
            typeof command !== "string" ||
            !commandName.test(command) ||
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

export async function replaceCatalog(db: D1Database, version: string, next: Catalog) {
    const saved = await db
        .prepare("UPDATE settings SET value=? WHERE id=2 AND json_extract(value,'$.version')=?")
        .bind(JSON.stringify(next), version)
        .run();
    return saved.meta.changes > 0;
}
