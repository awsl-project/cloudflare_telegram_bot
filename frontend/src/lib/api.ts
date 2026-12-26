import type { Item } from "../../../shared/admin";
export type { Item, Summary, BotStatus } from "../../../shared/admin";
export const date = (n: number) =>
  new Date(n * 1000).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export function score(item: Item) {
  if (item.confidence == null) return "未评分";
  const labels = { ad: "广告", scam: "诈骗", question: "提问", other: "其他" };
  const label = item.rescored_kind ? "补评" + labels[item.rescored_kind] : "置信度";
  return label + " " + Math.round(item.confidence * 100) + "%";
}
export const states: Record<string, string> = {
  pending: "待处理",
  ignored: "已忽略",
  deleted: "已删除",
  mistake: "误报",
  expired: "已过期",
  edited: "已编辑",
  deleting: "删除中",
  verified: "已验证",
  cancelled: "已取消",
  joining: "入群中",
  left: "已退群",
  verifying: "验证中",
  retry: "待重试",
  retry_muted: "等待恢复",
};
export async function api<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
  auth?: string,
): Promise<T> {
  const headers: Record<string, string> = { "x-admin-ui": "1", "Content-Type": "application/json" };
  if (auth) headers["x-admin-auth"] = auth;
  const r = await fetch("/admin/" + path, {
    method,
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "manual",
  });
  if (r.type === "opaqueredirect" || r.headers.has("x-admin-access")) {
    const message =
      r.status === 503
        ? "Cloudflare Access 配置不完整或有误，请检查团队域名和应用 AUD。"
        : "未通过 Cloudflare Access 验证，请从受保护的管理域名重新登录。";
    window.dispatchEvent(new CustomEvent("unauthorized", { detail: message }));
    throw new Error(message);
  }
  if (r.status === 401) {
    window.dispatchEvent(new Event("unauthorized"));
    throw new Error(auth ? "管理密钥有误，请重试。" : "请重新登录");
  }
  if (path === "discord/connect" && !r.ok) throw new Error("请检查 Discord Gateway 绑定和机器人配置。");
  if (path === "discord/sync" && !r.ok)
    throw new Error("同步失败，请检查 Discord 应用、机器人权限和频道白名单。");
  if (path === "settings" && r.status === 409)
    throw new Error("同一分支的文档目录不能重叠。共享同一知识库时，请在指定群组里多选。");
  if (path === "settings" && r.status === 400)
    throw new Error("请检查群组范围、仓库、分支、文档路径、HTTPS 地址和必填文案。");
  if (path === "wiki/sync" && r.status === 502)
    throw new Error("文档同步失败，请检查仓库权限、分支和 GitHub 限流。");
  if (path.startsWith("commands?") && r.status === 400)
    throw new Error("请检查命令名称、HTTPS 地址和 JSONPath 格式。");
  if (path.startsWith("commands?") && r.status === 409) throw new Error("命令列表已更新，请刷新后重试。");
  if (path.startsWith("bots/") && r.status === 409) throw new Error("其他页面已更新设置，请刷新后再编辑。");
  if (path.startsWith("bots/") && r.status === 400) throw new Error("请检查规则、数值范围和消息文案。");
  if (path.startsWith("reviews/") && r.status === 403)
    throw new Error("无法确认发送者或没有操作权限，请核对群组与用户身份。");
  if (!r.ok)
    throw new Error(
      r.status === 409
        ? "这条消息已更新或已处理，请刷新。"
        : r.status === 410
          ? "审核已过期。"
          : path.startsWith("reviews/") && r.status === 502
            ? "操作未全部完成，请刷新并检查群内消息和机器人权限。"
            : "请求失败（" + r.status + "），请检查服务配置。",
    );
  return (await r.json()) as T;
}
