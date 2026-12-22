export const date = (n: number) =>
  new Date(n * 1000).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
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
export type Item = {
  id?: string;
  scope: string;
  mid: number;
  title: string;
  body: string | null;
  sender: string;
  state?: string;
  sent: number;
  reason?: string;
  risk?: string;
  confidence?: number | null;
  rescored_kind?: "ad" | "scam" | "question" | "other" | null;
  context?: Item[];
  removal?: { count: number; version: string; canBan: boolean };
  reply?: number;
  quote?: string;
};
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
  const r = await fetch("/admin/" + path, { method, headers, body: JSON.stringify(body), cache: "no-store" });
  if (r.status === 401) {
    window.dispatchEvent(new Event("unauthorized"));
    throw new Error(auth ? "管理密钥有误，请重试。" : "请重新登录");
  }
  if (path === "commands" && r.status === 400)
    throw new Error("请检查命令名称、HTTPS 地址和 JSONPath 格式。");
  if (path === "commands" && r.status === 409)
    throw new Error("命令列表已更新，请刷新后重试。");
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
