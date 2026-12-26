import {
    validateRequest,
    commandName,
    maxCommands,
    reserved,
    type Command,
    type Catalog,
} from "../../shared/commands";
import type { Bindings } from "../type";
import { profile } from "../profiles";
import { endpoint, tokens } from "./webhook";

export function askConflict(commands: Command[]) {
    if (commands.some((c) => c.command === "ask") || commands.filter((c) => c.enabled).length >= maxCommands)
        return "开启 AI 问答时请保留 ask 命令名，最多启用 98 个自定义命令。";
}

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
        validateRequest(row);
        names.add(command);
        endpoint(url);
        if (path) tokens(path);
        return {
            command,
            description: description.trim(),
            enabled,
            url,
            method,
            passArgs,
            path,
            reply,
            headers: row.headers,
            body: row.body,
        };
    });
}

export async function catalog(env: Bindings, id = "discord"): Promise<Catalog> {
    if (id !== "discord") {
        await profile(env, id);
        const data = await env.DB.prepare("SELECT catalog FROM bot_profiles WHERE id=?")
            .bind(id)
            .first<string>("catalog");
        return JSON.parse(data!);
    }
    const read = () => env.DB.prepare("SELECT value FROM settings WHERE id=2").first<string>("value");
    const saved = await read();
    if (saved) return JSON.parse(saved);
    const initial: Catalog = { version: crypto.randomUUID(), commands: [] };
    const created = await env.DB.prepare("INSERT OR IGNORE INTO settings(id,value) VALUES(2,?)")
        .bind(JSON.stringify(initial))
        .run();
    if (created.meta.changes) return initial;
    return JSON.parse((await read())!);
}

export async function replaceCatalog(db: D1Database, version: string, next: Catalog, id: string) {
    if (id !== "discord") {
        const result = await db
            .prepare("UPDATE bot_profiles SET catalog=? WHERE id=? AND json_extract(catalog,'$.version')=?")
            .bind(JSON.stringify(next), id, version)
            .run();
        return result.meta.changes > 0;
    }
    const saved = await db
        .prepare("UPDATE settings SET value=? WHERE id=2 AND json_extract(value,'$.version')=?")
        .bind(JSON.stringify(next), version)
        .run();
    return saved.meta.changes > 0;
}
