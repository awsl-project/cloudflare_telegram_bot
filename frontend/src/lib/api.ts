import { tr, locale } from "@/lib/i18n";
import type { Actor, Item } from "../../../shared/admin";
export type { Item, Summary, BotStatus } from "../../../shared/admin";
export function memberLabel(actor?: Actor | null, sender?: string | number) {
  if (!actor && sender === "Bot") return tr("机器人");
  const id = actor?.id || (/^-?\d+$/.test(String(sender)) ? sender : undefined);
  const username = actor?.username ? "@" + actor.username : "";
  return [actor?.name, username, id && "ID " + id].filter(Boolean).join(" · ") || tr("身份未知");
}

export const date = (n: number) =>
  new Date(n * 1000).toLocaleString(locale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export function score(item: Item) {
  if (item.confidence == null) return tr("未评分");
  const labels = { ad: tr("广告"), scam: tr("诈骗"), question: tr("提问"), other: tr("其他") };
  const label = item.rescored_kind ? tr("补评") + labels[item.rescored_kind] : tr("置信度");
  return label + " " + Math.round(item.confidence * 100) + "%";
}
export const states = (): Record<string, string> => ({
  pending: tr("待处理"),
  ignored: tr("已忽略"),
  deleted: tr("已删除"),
  mistake: tr("误报"),
  expired: tr("已过期"),
  edited: tr("已编辑"),
  deleting: tr("删除中"),
  verified: tr("已验证"),
  cancelled: tr("已取消"),
  joining: tr("入群中"),
  left: tr("已退群"),
  verifying: tr("验证中"),
  retry: tr("待重试"),
  retry_muted: tr("等待恢复"),
});
let pending = 0;
const listeners = new Set<() => void>();

export function subscribeRequests(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const hasRequests = () => pending > 0;

export async function api<T = unknown>(path: string, method = "GET", body?: unknown, auth?: string) {
  if (++pending === 1) listeners.forEach((notify) => notify());
  try {
    return await request<T>(path, method, body, auth);
  } finally {
    if (--pending === 0) listeners.forEach((notify) => notify());
  }
}

async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  auth?: string,
): Promise<T> {
  const headers: Record<string, string> = { "x-admin-ui": "1", "Content-Type": "application/json" };
  if (auth) headers["x-admin-auth"] = auth;
  const r = await fetch("/api/" + path, {
    method,
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "manual",
  });
  if (r.type === "opaqueredirect" || r.headers.has("x-admin-access")) {
    const message =
      r.status === 503
        ? tr("Cloudflare Access 配置不完整或有误，请检查团队域名和应用 AUD。")
        : tr("未通过 Cloudflare Access 验证，请从受保护的管理域名重新登录。");
    window.dispatchEvent(new CustomEvent("unauthorized", { detail: message }));
    throw new Error(message);
  }
  if (r.status === 401) {
    window.dispatchEvent(new Event("unauthorized"));
    throw new Error(auth ? tr("管理密钥有误，请重试。") : tr("请重新登录"));
  }
  if (
    ((path.startsWith("config/") || path.startsWith("discord/servers?")) && [400, 409, 502].includes(r.status)) ||
    (path.startsWith("commands?bot=discord") && r.status === 422)
  )
    throw new Error(tr((await r.text()).slice(0, 120)));
  const endpoint = path.split("?")[0];
  if (endpoint === "discord/connect" && !r.ok) throw new Error(tr("请检查 Discord Bot Token 和应用配置。"));
  if (endpoint === "discord/manage" && !r.ok) throw new Error(tr("操作失败，请核对目标 ID、频道设置和机器人权限。"));
  if (endpoint === "discord/sync" && !r.ok)
    throw new Error(tr("Discord 菜单未能全部更新或核对。请检查应用、服务器权限和频道设置后重试。"));
  if (path === "settings" && r.status === 409)
    throw new Error(tr("同一分支的文档目录不能重叠。可在同一知识库中勾选多个群组或服务器。"));
  if (path === "settings" && r.status === 400)
    throw new Error(tr("请检查群组范围、仓库、分支、文档路径、HTTPS 地址和必填文案。"));
  if (path === "wiki/sync" && r.status === 502)
    throw new Error(tr("文档同步失败，请检查仓库权限、分支和 GitHub 限流。"));
  if (path.startsWith("commands?") && r.status === 400)
    throw new Error(tr("请检查命令名称、HTTPS 地址和 JSONPath 格式。"));
  if (path.startsWith("commands?") && r.status === 409) throw new Error(tr("命令列表已更新，请刷新后重试。"));
  if ((path.startsWith("bots/") || path.startsWith("discord/prompt?")) && r.status === 409)
    throw new Error(tr("其他页面已更新设置，请刷新后再编辑。"));
  if (path.startsWith("bots/") && r.status === 400) throw new Error(tr("请检查规则、数值范围和消息文案。"));
  if (path === "verification/timeout" && !r.ok)
    throw new Error(tr("无法移除，请刷新并检查验证状态及机器人权限。"));
  if (path === "messages/classify" && r.status === 403) throw new Error(tr("请先开启该群的广告审核。"));
  if (path.startsWith("reviews/") && r.status === 403)
    throw new Error(tr("无法确认发送者或没有操作权限，请核对群组与用户身份。"));
  if (!r.ok)
    throw new Error(
      r.status === 409
        ? tr("这条消息已更新或已处理，请刷新。")
        : r.status === 410
          ? tr("审核已过期。")
          : path.startsWith("reviews/") && r.status === 502
            ? tr("操作未全部完成，请刷新并检查群内消息和机器人权限。")
            : tr("请求失败（") + r.status + tr("），请检查服务配置。"),
    );
  return (await r.json()) as T;
}
