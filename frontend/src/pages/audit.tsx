import { useEffect, useState } from "react";
import { ChevronRight, ListFilter, History, X } from "lucide-react";
import { groupKey, groupName, messageSource } from "../../../shared/groups";
import type { Actor } from "../../../shared/admin";
import { api, date, memberLabel, states, type Summary } from "@/lib/api";
import { locale, tr } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Empty, Loading } from "@/components/common";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

const events = {
  message: "消息接收",
  ai: "AI 判定",
  rate_limited: "AI 限流（429）",
  compaction_failed: "上下文压缩失败",
  membership: "成员变动",
  verification: "入群验证",
  member_check: "成员检查",
  review: "消息审核",
  delete: "消息删除",
  ban: "成员封禁",
  kick: "移出成员",
  retry: "重试处理",
};
type Entry = {
  id: number;
  scope: string;
  sender: string;
  member?: Actor;
  operator?: Actor;
  event: keyof typeof events;
  mid: number | string | null;
  rev: number | null;
  occurred: number;
  recorded: number;
  detail: Record<string, unknown>;
};

function outcome({ detail: d, event }: Entry) {
  const labels: Record<string, string> = {
    ...states(),
    ad: tr("广告"),
    scam: tr("诈骗"),
    question: tr("提问"),
    other: tr("其他"),
    sent: tr("已回复"),
    classified: tr("已分类"),
    review_created: tr("已加入审核"),
    not_question: tr("非提问"),
    below_ad_threshold: tr("低于审核阈值"),
    below_reply_threshold: tr("低于回复阈值"),
    queued: tr("已入队"),
    stored: tr("已记录"),
    superseded: tr("记录已变更"),
    not_flagged: tr("未发现广告"),
    skipped: tr("跳过回复"),
    cooldown: tr("冷却中"),
    reply_disabled: tr("答疑已关闭"),
    moderation_disabled: tr("审核已关闭"),
    classification_failed: tr("分类失败"),
    answer_failed: tr("答疑失败"),
    failed: tr("失败"),
    confirmed: tr("已确认封禁"),
    already_banned: tr("此前已封禁"),
    protected: tr("受保护成员"),
    kicked: tr("已封禁"),
    member: tr("群成员"),
    restricted: tr("受限成员"),
    timeout_removed: tr("超时移除"),
    timeout_failed: tr("移除失败"),
  };
  const label = (value: unknown) => labels[String(value)] || String(value ?? "");
  if (event === "membership")
    return [d.before, d.after].map((m) => label((m as { status?: string })?.status)).join(" → ");
  if (event === "delete") return d.accepted ? tr("请求已受理") : tr("失败");
  if (event === "retry") return Array.isArray(d.failed) && d.failed.length ? tr("部分失败") : tr("已重试");
  if (event === "review" && Number(d.status) >= 400) return tr("失败") + " · " + d.status;
  const score =
    typeof d.confidence === "number" ? label(d.kind) + " " + Math.round(d.confidence * 100) + "%" : "";
  const result = d.result === "sent" && d.fallback === "answer_failed"
    ? tr("已发送失败提示")
    : label(d.result ?? d.action ?? d.status);
  return [
    d.compactionFailure && tr("上下文压缩失败"),
    d.rateLimitCount && tr("限流 429×{0}", Number(d.rateLimitCount)),
    score,
    result,
  ].filter(Boolean).join(" · ");
}

const initial = { group: "", event: "", sender: "", mid: "", since: "", until: "", scope: "" };
function query(filters: typeof initial) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (!value.trim()) continue;
    if (key === "since" || key === "until") {
      const day = new Date(value + "T00:00:00");
      if (key === "until") day.setDate(day.getDate() + 1);
      params.set(key, String(day.getTime() / 1000));
    } else params.set(key === "sender" && !/^-?\d+$/.test(value.trim()) ? "member" : key, value.trim());
  }
  return params.toString();
}
export function Audit({ summary, version }: { summary: Summary; version: number }) {
  const [filters, setFilters] = useState(initial);
  const [advanced, setAdvanced] = useState(false);
  const [selected, setSelected] = useState<Entry>();
  const [rows, setRows] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState(0);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const params = query(filters);
  const change = (next: typeof initial) => {
    setFilters(next);
    setCursor(0);
    setSelected(undefined);
  };
  useEffect(() => {
    if (cursor) setCursor(0);
    setSelected(undefined);
  }, [version]);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError("");
    if (!cursor) setRows([]);
    const timer = setTimeout(
      async () => {
        try {
          const data = await api<Entry[]>("audit?" + params + (cursor ? "&before=" + cursor : ""));
          if (!active) return;
          setRows((old) => (cursor ? [...old, ...data] : data));
          setMore(data.length === 100);
        } catch (e) {
          if (active) setError((e as Error).message);
        } finally {
          if (active) setBusy(false);
        }
      },
      cursor ? 0 : 220,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [params, cursor, version]);
  function group(scope: string) {
    const [owner, id] = scope.split(":");
    const key = owner === "discord" ? scope : "telegram:" + id;
    const g = summary.groups.find((g) => groupKey(g) === key);
    const name = g ? groupName(g, tr) : key;
    if (owner === "discord") return name;
    const bot = summary.bots.find((b) => b.id === owner);
    return summary.bots.length > 1 ? (bot?.name || owner) + " · " + name : name;
  }
  const stamp = (time: number) => new Date(time * 1000).toLocaleString(locale, { hour12: false });
  return (
    <div className="wrap">
      <h1 className="flex items-center justify-between">
        {tr("审计日志")}
        {params && (
          <Button size="sm" variant="ghost" className="text-primary" onClick={() => change(initial)}>
            <X />
            {tr("清空筛选")}
          </Button>
        )}
      </h1>
      <p className="lead">{tr("按记录时间倒序显示，最多保留 30 天。点击成员姓名查看该群内的时间线。")}</p>
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Select
          aria-label={tr("群组与频道")}
          value={filters.group}
          onChange={(e) => change({ ...filters, group: e.target.value, scope: "" })}
        >
          <option value="">{tr("全部群组")}</option>
          {summary.groups.map((g) => (
            <option key={groupKey(g)} value={groupKey(g)}>
              {groupName(g, tr)}
            </option>
          ))}
        </Select>
        <Select
          className="max-sm:col-span-full"
          aria-label={tr("事件类型")}
          value={filters.event}
          onChange={(e) => change({ ...filters, event: e.target.value })}
        >
          <option value="">{tr("全部事件")}</option>
          {Object.entries(events).map(([k, v]) => (
            <option key={k} value={k}>
              {tr(v)}
            </option>
          ))}
        </Select>
        <Button
          variant={advanced ? "secondary" : "ghost"}
          size="icon"
          className="max-sm:col-start-2 max-sm:row-start-1"
          aria-label={tr("筛选")}
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
        >
          <ListFilter />
        </Button>
      </div>
      {advanced && (
        <div className="mt-3 grid items-end gap-3 min-[380px]:grid-cols-2 md:grid-cols-4">
          {(["sender", "mid", "since", "until"] as const).map((key, i) => (
            <label key={key} className="min-w-0 text-xs text-muted-foreground">
              {tr(["成员姓名或 ID", "消息 ID", "开始日期", "结束日期"][i])}
              <Input
                className="mt-1 min-w-0 text-foreground"
                type={i > 1 ? "date" : "text"}
                value={filters[key]}
                placeholder={["@username", "12345"][i]}
                max={i > 1 ? new Date().toLocaleDateString("sv-SE") : undefined}
                onChange={(e) =>
                  change({ ...filters, [key]: e.target.value, scope: key === "sender" ? "" : filters.scope })
                }
              />
            </label>
          ))}
        </div>
      )}
      {(filters.scope ||
        (!advanced && (filters.sender || filters.mid || filters.since || filters.until))) && (
        <p className="mt-3 break-all text-sm text-primary">
          {[filters.scope, filters.sender, filters.mid && "#" + filters.mid, filters.since, filters.until]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      <div className="mt-4 divide-y border-t">
        {rows.map((row) => (
          <div
            key={row.id}
            className="grid grid-cols-[1fr_auto] items-center gap-x-2 py-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
          >
            <button
              className="min-w-0 py-1 text-left hover:text-primary sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] sm:items-center sm:gap-3"
              onClick={() => setSelected(row)}
            >
              <span className="block min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {tr(events[row.event] ?? row.event)}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{group(row.scope)}</span>
              </span>
              <span className="block text-sm text-pretty [overflow-wrap:anywhere]">{outcome(row)}</span>
            </button>
            <button
              disabled={!row.member && !/^-?\d+$/.test(row.sender)}
              title={memberLabel(row.member, row.sender)}
              className="col-start-1 col-span-2 row-start-2 w-fit max-w-full truncate text-xs text-primary disabled:text-muted-foreground sm:col-auto sm:row-auto sm:max-w-[22vw] sm:py-3"
              onClick={() => {
                change({
                  ...initial,
                  scope: row.scope,
                  sender: row.member?.id || row.sender,
                  group: row.scope.startsWith("discord:") ? row.scope : "telegram:" + row.scope.split(":")[1],
                });
                document.querySelector("main")?.scrollTo(0, 0);
              }}
            >
              {memberLabel(row.member, row.sender)}
            </button>
            <button
              className="col-start-2 row-start-1 flex items-center gap-1 py-3 text-muted-foreground sm:col-auto sm:row-auto"
              onClick={() => setSelected(row)}
            >
              <time title={stamp(row.occurred)}>{date(row.occurred)}</time>
              <ChevronRight size={15} />
            </button>
          </div>
        ))}
      </div>
      {error ? (
        <Empty text={error} />
      ) : busy && !rows.length ? (
        <Loading />
      ) : !rows.length ? (
        <Empty text={tr("暂无记录")} icon={History} />
      ) : (
        more && (
          <Button
            loading={busy}
            variant="ghost"
            className="my-3 w-full text-primary"
            onClick={() => setCursor(rows[rows.length - 1].id)}
          >
            {tr("加载更多")}
          </Button>
        )
      )}
      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
      >
        {selected && (
          <SheetContent
            className="w-[92vw] overflow-y-auto p-6 pt-[calc(env(safe-area-inset-top)+22px)] sm:max-w-md"
            aria-describedby={undefined}
          >
            <SheetTitle>
              {tr(events[selected.event] ?? selected.event)} · #{selected.id}
            </SheetTitle>
            <p className="break-words text-lg font-semibold">{outcome(selected)}</p>
            <dl className="divide-y text-sm">
              {[
                [tr("群组与频道"), group(selected.scope)],
                [tr("来源"), selected.scope],
                [tr("成员信息"), memberLabel(selected.member, selected.sender)],
                [
                  tr("消息 ID"),
                  selected.mid == null
                    ? null
                    : messageSource({ scope: selected.scope, mid: selected.mid }).id,
                ],
                [tr("事件时间"), stamp(selected.occurred)],
                [tr("记录时间"), stamp(selected.recorded)],
                [tr("更新序号"), selected.rev],
                [
                  tr("操作者"),
                  selected.detail.actor
                    ? (
                        {
                          bot: tr("本机器人"),
                          self: tr("成员本人"),
                          other_user: tr("其他用户"),
                          other_bot: tr("其他机器人"),
                        } as Record<string, string>
                      )[String(selected.detail.actor)]
                    : null,
                ],
                [
                  tr("操作账号"),
                  selected.detail.actor
                    ? memberLabel(selected.operator, selected.detail.operatorId as string | undefined)
                    : null,
                ],
                [tr("推送受理数"), selected.detail.pushes as number | undefined],
                [tr("模型"), selected.detail.model as string | undefined],
                [tr("分类限流次数"), selected.detail.classification429 as number | undefined],
                [tr("答疑限流次数"), selected.detail.answer429 as number | undefined],
                [tr("压缩限流次数"), selected.detail.compaction429 as number | undefined],
                [
                  tr("建议重试间隔"),
                  typeof selected.detail.retryAfterSeconds === "number"
                    ? tr("{0} 秒", selected.detail.retryAfterSeconds)
                    : null,
                ],
                [
                  tr("压缩触发原因"),
                  ({
                    threshold: tr("达到压缩阈值"),
                    overflow: tr("上下文超限"),
                    manual: tr("手动压缩"),
                  } as Record<string, string>)[String(selected.detail.compactionFailure)],
                ],
                [tr("压缩响应状态"), selected.detail.compactionStatus as number | undefined],
                [
                  tr("耗时"),
                  typeof selected.detail.elapsedMs === "number" ? selected.detail.elapsedMs + " ms" : null,
                ],
              ].map(
                ([k, v]) =>
                  v != null && (
                    <div className="flex justify-between gap-3 py-3" key={k}>
                      <dt className="shrink-0 text-muted-foreground">{k}</dt>
                      <dd className="text-right [overflow-wrap:anywhere]">{v}</dd>
                    </div>
                  ),
              )}
            </dl>
            <details>
              <summary className="cursor-pointer font-semibold">{tr("事件详情")}</summary>
              <pre className="mt-3 rounded-xl bg-foreground/5 p-4 text-xs leading-5 whitespace-pre-wrap break-all">
                {JSON.stringify(selected.detail, null, 2)}
              </pre>
            </details>
          </SheetContent>
        )}
      </Sheet>
    </div>
  );
}
