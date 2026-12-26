import { enabledFeatures } from "../../../shared/admin";
import { tr, locale } from "@/lib/i18n";
import { ReviewIdentity } from "@/components/review-identity";
import { messageSource } from "../../../shared/groups";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCheck,
  Inbox,
  MessagesSquare,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import { api, date, type Summary, type Item } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty } from "@/components/common";
import { GroupAvatar } from "@/components/group-avatar";
import { cn } from "@/lib/utils";

function Activity({ activity }: { activity: Summary["activity"] }) {
  const [hover, setHover] = useState<number>();
  const hour = Math.floor(Date.now() / 3600000);
  const series = Array.from({ length: 24 }, (_, i) => {
    const h = hour - 23 + i;
    return {
      label: new Date(h * 3600000).toTimeString().slice(0, 3) + "00",
      total: activity.find((a) => a.hour === h)?.total || 0,
    };
  });
  const peak = Math.max(...series.map((x) => x.total));
  const step = Math.max(1, Math.ceil(peak / 4));
  return (
    <section className="panel py-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2>{tr("消息趋势")}</h2>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-2 rounded-full bg-primary" />
          {tr("每小时消息量")}
          <span className="mx-1 h-3 border-l" />
          {tr("近 24 小时")}
        </span>
      </div>
      <div className="relative h-48 pt-3 pb-7 pl-8">
        <div className="relative h-full">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="absolute w-full border-t border-dashed border-foreground/10"
              style={{ bottom: i * 25 + "%" }}
            >
              <span className="absolute right-full -mt-2.5 mr-3 text-[11px] text-muted-foreground">
                {i * step}
              </span>
            </div>
          ))}
          <div className="absolute inset-0 flex justify-between" onMouseLeave={() => setHover(undefined)}>
            {series.map(({ total, label }, i) => (
              <button
                key={i}
                aria-label={label + "，" + total + tr(" 条消息")}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(undefined)}
                onMouseEnter={() => setHover(i)}
                onClick={() => setHover(i)}
                className="relative flex h-full flex-1 items-end justify-center rounded-sm outline-none"
              >
                <span
                  className={cn(
                    "w-[60%] max-w-6 rounded-t-[5px] rounded-b-[2px] transition-colors",
                    hover === i ? "bg-primary" : total ? "bg-primary/80" : "bg-border",
                  )}
                  style={{ height: Math.max(1.5, (total / (4 * step)) * 100) + "%" }}
                />
                {hover === i && (
                  <span
                    className={cn(
                      "absolute z-10 mb-2 whitespace-nowrap rounded-md bg-[var(--panel)] px-2.5 py-1.5 text-xs font-medium text-foreground shadow-lg",
                      i < 3 ? "left-0" : i > 20 ? "right-0" : "",
                    )}
                    style={{ bottom: (total / (4 * step)) * 100 + "%" }}
                  >
                    {label} · {total} {tr("条")}
                  </span>
                )}
                {(i === 23 || i % 4 === 0) && (
                  <span
                    className={cn(
                      "absolute -bottom-6 text-[11px] text-muted-foreground",
                      i % 8 !== 0 && i !== 23 && "hidden sm:block",
                      i === 23 && "right-0",
                    )}
                  >
                    {label}
                  </span>
                )}
              </button>
            ))}
          </div>
          {!peak && (
            <span className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 bg-background px-4 text-sm text-muted-foreground">
              {tr("暂无消息")}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

export function Overview({ summary: s, version }: { summary: Summary; version: number }) {
  const [rows, setRows] = useState<Item[]>();
  const [fail, setFail] = useState(false);
  useEffect(() => {
    let active = true;
    setFail(false);
    api<Item[]>("list/reviews?state=pending")
      .then((r) => {
        if (active) setRows(r.slice(0, 5));
      })
      .catch(() => {
        if (active) setFail(true);
      });
    return () => {
      active = false;
    };
  }, [version]);
  const enabled = s.groups.filter((g) =>
    g.platform === "discord" ? g.flags.some(Boolean) : s.bots.some((bot) => enabledFeatures(bot, g).length),
  ).length;
  const metrics = [
    [tr("群聊消息"), s.stats.total, MessagesSquare, "text-emerald-500", "messages", tr("近 24 小时")],
    [tr("待审核"), s.stats.pending, Inbox, "text-primary", "reviews", tr("当前")],
    [tr("待验证"), s.stats.verifying, UserRoundCheck, "text-orange-500", "verification", tr("当前")],
    [tr("已删除"), s.stats.removed, Trash2, "text-rose-500", "reviews/deleted", tr("近 24 小时")],
  ] as const;
  return (
    <div className="wrap">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1>{tr("工作概览")}</h1>
        <span className="text-sm text-muted-foreground">
          {new Date().toLocaleDateString(locale, { month: "long", day: "numeric", weekday: "long" })}
        </span>
      </div>
      <a
        href="/bots"
        className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary"
      >
        {s.bots.length + s.services.discordBots.length} {tr("个 Bot ·")} {tr("已启用 {0} 个群", enabled)}{" "}
        <ArrowUpRight size={14} />
      </a>
      <section className="metrics">
        {metrics.map(([label, v, Icon, color, route, period]) => (
          <a key={label} href={"/" + route} className="group grid row-span-2 grid-rows-subgrid gap-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Icon className={color} size={17} />
              {label}
              <ArrowUpRight className="ml-auto hidden size-3.5 opacity-60 group-hover:opacity-100 lg:block" />
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <b className="text-3xl font-bold tracking-tight tabular-nums lg:text-[36px]">
                {v.toLocaleString()}
              </b>
              <span className="text-xs text-muted-foreground">{period}</span>
            </div>
          </a>
        ))}
      </section>
      <Activity activity={s.activity} />
      <section className="panel mt-5 py-4">
        <div className="mb-2 flex items-center justify-between">
          <h2>{tr("最近待审")}</h2>
          <Button asChild variant="ghost" size="sm" className="text-primary">
            <a href="/reviews">
              {tr("查看全部")} <ArrowRight />
            </a>
          </Button>
        </div>
        {fail ? (
          <Empty text={tr("读取失败，请刷新")} />
        ) : !rows ? (
          <Skeleton className="h-16" />
        ) : !rows.length ? (
          <Empty icon={CheckCheck} text={tr("待审消息已处理完毕")} />
        ) : (
          rows.map((r) => (
            <a
              className="flex items-center group gap-3 border-b py-4 last:border-b-0"
              href={"/reviews/" + r.id}
              key={r.id}
            >
              <GroupAvatar group={messageSource(r).group} />
              <div className="min-w-0 flex-1 text-sm">
                <b className="block truncate text-base group-hover:text-primary">{r.nickname || r.title}</b>
                <ReviewIdentity item={r} />
                <p className="truncate text-muted-foreground">{r.body}</p>
              </div>
              <time>{date(r.sent)}</time>
            </a>
          ))
        )}
      </section>
    </div>
  );
}
