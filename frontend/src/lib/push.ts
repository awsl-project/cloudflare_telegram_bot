import { tr } from "@/lib/i18n";
import { api } from "./api";
export const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export async function subscribe(key: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error(tr("请允许浏览器发送通知"));
  if (!(await navigator.serviceWorker.getRegistration())) throw new Error(tr("推送服务未就绪，请刷新后重试"));
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  const sub = old ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  const device =
    navigator.userAgent.match(/iPhone|iPad|Android|Macintosh|Windows|Linux/)?.[0] || tr("浏览器");
  await api("devices", "POST", { device, subscription: sub.toJSON() });
}

async function subscriptionId(sub: PushSubscription) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function currentDevice() {
  if (!supported || Notification.permission !== "granted") return null;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  return sub ? subscriptionId(sub) : null;
}

export async function unsubscribe(id: string) {
  await api("devices/" + id, "DELETE");
  if (!supported) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub && (await subscriptionId(sub)) === id) await sub.unsubscribe();
}
