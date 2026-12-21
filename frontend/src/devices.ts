import { api, date, empty, esc, icon, toast, type Summary } from "./ui.js";

export const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export function devices(s: Summary) {
    const hint = !s.pushKey
        ? "尚未配置 VAPID_KEYS 和 VAPID_SUBJECT。"
        : !supported
          ? "请使用支持 Web Push 的浏览器，iPhone 需先添加到主屏幕。"
          : Notification.permission === "denied"
            ? "通知权限已关闭，请先在设备设置里允许通知。"
            : "仅推送审核提醒，锁屏不显示原文。iPhone 请先将网页添加到主屏幕。";
    return `<div class="block"><h2>Web Push</h2><div class="line"><div><h3>此设备</h3><p>${hint}</p></div>
    <button class="primary" data-action="subscribe" ${!s.pushKey || !supported || Notification.permission === "denied" ? "disabled" : ""}>${icon("bell")}开启通知</button></div></div>
    <div class="block"><h2>已订阅设备 · ${s.devices.length}</h2>${
        s.devices
            .map(
                (
                    d,
                ) => `<div class="line"><div><h3>${esc(d.device)}</h3><p>${date(d.created)} 订阅</p></div><div class="row">
    <button class="outline" data-action="test" data-id="${esc(d.id)}">发送测试</button>
    <button class="outline" data-action="remove" data-id="${esc(d.id)}">取消订阅</button></div></div>`,
            )
            .join("") || empty("bell", "还没有订阅设备")
    }</div>`;
}

export async function subscribe(key: string) {
    if ((await Notification.requestPermission()) !== "granted") throw new Error("请允许浏览器发送通知");
    const reg = await navigator.serviceWorker.ready;
    const old = await reg.pushManager.getSubscription();
    const sub = old ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    const device = navigator.userAgent.match(/iPhone|iPad|Android|Macintosh|Windows|Linux/)?.[0] || "浏览器";
    await api("devices", "POST", { device, subscription: sub.toJSON() });
    toast("已开启通知，可发送测试");
}

export async function unsubscribe(id: string) {
    await api("devices/" + id, "DELETE");
    if (supported) {
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (sub) {
            const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint));
            const current = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
            if (current === id) await sub.unsubscribe();
        }
    }
    toast("已取消订阅");
}
