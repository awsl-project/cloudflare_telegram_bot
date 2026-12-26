import { Routes, type APIApplication } from "discord-api-types/v10";
import { REST, type ResponseLike } from "@discordjs/rest";

export function discord(token: string) {
    return new REST({
        hashSweepInterval: 0,
        handlerSweepInterval: 0,
        timeout: 10000,
        retries: 0,
        async makeRequest(url, init) {
            const response = await fetch(url, { ...init, redirect: "manual" } as RequestInit);
            if (response.status >= 300 && response.status < 400) throw new Error("Unexpected Discord redirect");
            return response as ResponseLike;
        },
    }).setToken(token);
}

export async function application(token: string) {
    return await discord(token).get(Routes.currentApplication()) as APIApplication;
}
