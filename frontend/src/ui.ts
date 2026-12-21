const icons = {
    menu: "M3 6h18M3 12h18M3 18h18",
    overview: "M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z",
    reviews: "M3 14 6 4h12l3 10v6H3zM3 14h5l2 3h4l2-3h5",
    messages: "M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 2-2M7 9h10M7 13h6",
    verification: "M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5zM8 12l3 3 5-6",
    groups: "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4a3.5 3.5 0 0 1 0 7M18 14q4 1 4 6",
    bell: "M4 17q2-3 2-8a6 6 0 0 1 12 0q0 5 2 8zM10 20q2 3 4 0M12 2v1",
    settings: "M4 7h4m4 0h8M4 17h8m4 0h4M8 4v6h4V4zM12 14v6h4v-6z",
    refresh: "M20 10a8.5 8.5 0 0 0-15-4L3 9m0-6v6h6M4 14a8.5 8.5 0 0 0 15 4l2-3m0 6v-6h-6",
    moon: "M20 14A9 9 0 0 1 10 3a9.5 9.5 0 1 0 10 11",
    sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
    exit: "M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    back: "M20 12H4m6-6-6 6 6 6",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
    check: "m4 12 5 5L20 6",
    lock: "M5 10h14v11H5zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2",
    eye: "M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
};
export const icon = (name: string) =>
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    icons[name as keyof typeof icons] +
    '"/></svg>';
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
export const esc = (s: unknown) =>
    String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
export const date = (n: number) =>
    new Date(n * 1000).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
export const empty = (name: string, text: string, p = "") =>
    '<div class="empty">' + icon(name) + "<strong>" + esc(text) + "</strong><p>" + esc(p) + "</p></div>";
export type Summary = {
    ready: boolean;
    groups: { id: string; flags: boolean[] }[];
    model: string;
    pushKey?: string;
    bot: string;
    stats: { pending: number; removed: number; total: number; verifying: number };
    activity: { hour: number; total: number }[];
    devices: { id: string; device: string; created: number }[];
    settings: { days: number; count: number; cooldown: number };
};
let timer: number;
export function toast(message: string) {
    const box = $("#toast");
    box.textContent = message;
    box.hidden = false;
    clearTimeout(timer);
    timer = window.setTimeout(() => (box.hidden = true), 3500);
}
export async function api<T = unknown>(path: string, method = "GET", body?: unknown, auth?: string): Promise<T> {
    const headers: Record<string, string> = { "x-admin-ui": "1", "Content-Type": "application/json" };
    if (auth) headers["x-admin-auth"] = auth;
    const r = await fetch("/admin/" + path, { method, headers, body: JSON.stringify(body), cache: "no-store" });
    if (r.status === 401) {
        $("#app").hidden = true;
        $("#page").replaceChildren();
        $("#login").hidden = false;
        $("#secret").focus();
        throw new Error(auth ? "管理密钥有误，请重试。" : "请重新登录");
    }
    if (!r.ok)
        throw new Error(
            r.status === 409
                ? "这条消息已更新或已处理，请刷新。"
                : r.status === 410
                  ? "审核已过期。"
                  : path.startsWith("reviews/") && r.status === 502
                    ? "删除失败，请检查机器人权限或原消息是否还在。"
                    : "请求失败（" + r.status + "），请检查服务配置。",
        );
    return (await r.json()) as T;
}
export async function confirmDialog(title: string, body: string) {
    const dialog = $<HTMLDialogElement>("dialog");
    $("#question").textContent = title;
    $("#warning").textContent = body;
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise<boolean>((resolve) =>
        dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true }),
    );
}
