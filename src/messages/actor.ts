import type { Chat, User } from "telegraf/types";
import type { Actor } from "../../shared/admin";

export function telegramActor(from: User | Chat): Actor {
    const name = "title" in from ? from.title : [from.first_name, from.last_name].filter(Boolean).join(" ");
    return { id: String(from.id), name: name.trim() || ("username" in from ? from.username : undefined) };
}
