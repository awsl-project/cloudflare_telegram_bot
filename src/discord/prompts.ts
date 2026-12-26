import type { DiscordPrompt } from "../../shared/admin";
import { discordServerKey } from "../../shared/groups";

const neutral = "You are a general-purpose assistant for this Discord server. Introduce yourself neutrally. Do not infer a project affiliation or identity from chat history, previous replies or reference material.";

export async function discordPrompt(db: D1Database, scope: string): Promise<DiscordPrompt> {
    const value = await db.prepare("SELECT json_extract(value, ?) AS prompt FROM settings WHERE id=10")
        .bind('$."' + discordServerKey(scope) + '"').first<string>("prompt");
    const prompt: DiscordPrompt | null = value ? JSON.parse(value) : null;
    return { instructions: prompt?.instructions?.trim() || neutral, version: prompt?.version ?? "" };
}

export async function saveDiscordPrompt(db: D1Database, server: string, instructions: string, version: string) {
    const path = '$."' + server + '"';
    const next: DiscordPrompt = { instructions: instructions.trim(), version: crypto.randomUUID() };
    const [, update] = await db.batch([
        db.prepare("INSERT OR IGNORE INTO settings(id,value) VALUES(10,'{}')"),
        db.prepare(`UPDATE settings SET value=json_set(value,?,json(?))
            WHERE id=10 AND coalesce(json_extract(value,?), '')=?`)
            .bind(path, JSON.stringify(next), path + ".version", version),
    ]);
    return update.meta.changes === 1;
}
