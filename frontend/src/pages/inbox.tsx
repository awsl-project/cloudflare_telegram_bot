import { navigate } from "@/lib/navigation";
import { tr, locale } from "@/lib/i18n";
import { ReviewIdentity } from "@/components/review-identity";
import { groupName, groupKey, messageSource, scopeBot } from "../../../shared/groups";
import { Fragment, useEffect, useLayoutEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { DropdownMenu as Menu, Popover } from "radix-ui";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ListFilter,
  Search,
  X,
} from "lucide-react";
import { useRecords } from "@/lib/use-records";
import { type Summary, states, date, memberLabel } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GroupAvatar } from "@/components/group-avatar";
import { Detail } from "@/components/record-detail";
import { Empty, Status, Loading } from "@/components/common";

const tabs = {
  reviews: ["pending", "priority", "deleted", "ignored", "mistake", "all"],
  verification: ["all", "pending", "overdue", "expired", "verified", "cancelled"],
  messages: ["all", "human", "bot"],
};
function day(sent: number) {
  const date = new Date(sent * 1000);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return tr("今天");
  today.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return tr("昨天");
  return date.toLocaleDateString(locale);
}

type Props = {
  groups: Summary["groups"];
  bots: { id: string; name: string }[];
  tools: HTMLDivElement | null;
  kind: keyof typeof tabs;
  title: string;
  version: number;
  id?: string;
  initial?: string;
  refresh: () => void;
};
export function Inbox({ groups, bots, tools, kind, title, version, id, initial, refresh }: Props) {
  const labels = {
    ...states(),
    priority: tr("优先审核"),
    overdue: tr("已超时"),
    all: tr("全部"),
    human: tr("群成员"),
    bot: tr("机器人回复"),
  } as Record<string, string>;
  const [filter, setFilter] = useState(initial || tabs[kind][0]);
  const [bot, setBot] = useState("");
  const [group, setGroup] = useState("");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const expanded = useRef<HTMLElement>(null);
  const params = new URLSearchParams({
    q: query,
    [kind === "messages" ? "author" : "state"]: filter === "all" ? "" : filter,
  });
  if (bot) params.set("bot", bot);
  if (group) params.set("group", group);
  const url = "list/" + kind + "?" + params;
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 240);
    return () => clearTimeout(timer);
  }, [input]);
  const { rows, selected, setSelected, more, loading, loadMore, detail, detailError, error, active } =
    useRecords(url, version, id);
  useLayoutEffect(() => {
    const row = expanded.current;
    if (!row) return;
    const { top, bottom } = row.getBoundingClientRect();
    if (top < 64 || bottom > window.innerHeight - 90) row.scrollIntoView({ block: "start" });
  }, [selected, detail]);
  if (id) {
    return (
      <div className="wrap">
        <Button asChild variant="ghost" className="mb-4 text-primary">
          <a href="/reviews">
            <ArrowLeft />
            {tr("返回消息审核")}
          </a>
        </Button>
        {detailError ? (
          <Empty text={detailError} />
        ) : !detail ? (
          <Loading />
        ) : (
          <article className="record expanded">
            <h1 className="flex items-center gap-3 text-lg tracking-normal text-foreground [overflow-wrap:anywhere]">
              <GroupAvatar group={messageSource(detail).group} size={32} />
              {detail.nickname || detail.title}
            </h1>
            <div className="sm:ml-11">
              <ReviewIdentity item={detail} />
            </div>
            <div className="my-2 flex items-center gap-3 sm:ml-11">
              <Status value={detail.state} />
              <time>{date(detail.sent)}</time>
            </div>
            <Detail
              item={detail}
              onChange={() => {
                navigate("/reviews");
                refresh();
              }}
            />
          </article>
        )}
      </div>
    );
  }
  const index = selected && rows ? rows.indexOf(selected) : -1;
  const filtered = filter !== tabs[kind][0];
  const choices = groups.filter((g) => {
    if (!bot) return kind === "messages" || g.platform === "telegram";
    return g.platform === "discord" ? g.discordBot === bot : g.bots?.includes(bot);
  });
  const chosen = choices.find((g) => groupKey(g) === group);
  const heading = kind === "reviews" && !filtered ? tr("全部待审") : title;
  const current = active ? (detail?.id === active ? detail : undefined) : selected;
  return (
    <div className="wrap">
      <h1 className="flex items-baseline justify-between gap-3">
        {heading}
        {rows && (
          <span className="page-count">
            {rows.length}
            {more && "+"}
          </span>
        )}
      </h1>
      {tools &&
        createPortal(
          <>
            {kind !== "verification" && rows && rows.length > 1 && (
              <div className="stepper">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={tr("上一条")}
                  disabled={index < 1}
                  onClick={() => setSelected(rows?.[index - 1])}
                >
                  <ChevronUp />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={tr("下一条")}
                  disabled={index + 1 >= rows.length}
                  onClick={() => setSelected(rows?.[index + 1])}
                >
                  <ChevronDown />
                </Button>
              </div>
            )}
            <Popover.Root>
              <Popover.Trigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={tr("搜索") + title}
                  className={cn(input && "text-primary")}
                >
                  <Search />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  className="action-menu w-80 max-w-[92vw]"
                  sideOffset={6}
                  collisionPadding={12}
                  align="end"
                >
                  <Input
                    aria-label={tr("搜索") + title}
                    placeholder={tr("搜索") + title}
                    value={input}
                    className="rounded-2xl bg-transparent pr-11"
                    onChange={(e) => setInput(e.target.value)}
                  />
                  {input && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="absolute top-1/2 right-2 -translate-y-1/2"
                      aria-label={tr("清空搜索")}
                      onClick={() => setInput("")}
                    >
                      <X />
                    </Button>
                  )}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <Menu.Root>
              <Menu.Trigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn((filtered || group || bot) && "text-primary")}
                  aria-label={tr("筛选")}
                >
                  <ListFilter />
                </Button>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content
                  align="end"
                  sideOffset={6}
                  collisionPadding={12}
                  className="action-menu max-h-[min(70dvh,var(--radix-dropdown-menu-content-available-height))] max-w-[min(85vw,330px)] overflow-y-auto"
                >
                  {bots.length > 1 && (
                    <>
                      <Menu.Label className="px-3 py-1.5 text-xs text-muted-foreground">Bot</Menu.Label>
                      <Menu.RadioGroup value={bot} onValueChange={(value) => { setBot(value); setGroup(""); }}>
                        {[{ id: "", name: tr("全部 Bot") }, ...bots].map((b) => (
                          <Menu.RadioItem key={b.id} value={b.id}>
                            <span className="truncate">{b.name}</span>
                            <Menu.ItemIndicator className="ml-auto text-primary">
                              <Check />
                            </Menu.ItemIndicator>
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioGroup>
                      <Menu.Separator className="my-1 border-t" />
                    </>
                  )}
                  <Menu.Label className="px-3 py-1.5 text-xs text-muted-foreground">
                    {kind === "messages" ? tr("发送者") : tr("状态")}
                  </Menu.Label>
                  <Menu.RadioGroup
                    value={filter}
                    onValueChange={(value) => {
                      if (initial) history.replaceState(null, "", "/reviews");
                      setFilter(value);
                    }}
                  >
                    {tabs[kind].map((t) => (
                      <Menu.RadioItem value={t} key={t}>
                        {labels[t]}
                        <Menu.ItemIndicator className="ml-auto text-primary">
                          <Check />
                        </Menu.ItemIndicator>
                      </Menu.RadioItem>
                    ))}
                  </Menu.RadioGroup>
                  {choices.length > 0 && (
                    <>
                      <Menu.Separator className="my-1 border-t" />
                      <Menu.Label className="px-3 py-1.5 text-xs text-muted-foreground">
                        {tr("群组与频道")}
                      </Menu.Label>
                      <Menu.RadioGroup value={group} onValueChange={setGroup}>
                        <Menu.RadioItem value="">
                          {tr("全部群组")}
                          <Menu.ItemIndicator className="ml-auto text-primary">
                            <Check />
                          </Menu.ItemIndicator>
                        </Menu.RadioItem>
                        {choices.map((g) => (
                          <Menu.RadioItem
                            value={groupKey(g)}
                            key={groupKey(g)}
                            aria-label={groupName(g, tr)}
                            title={g.id}
                          >
                            <GroupAvatar group={g.id} size={20} />
                            <span className="truncate">{groupName(g, tr)}</span>
                            {g.platform === "discord" && (
                              <span className="text-xs text-muted-foreground">Discord</span>
                            )}
                            <Menu.ItemIndicator className="ml-auto text-primary">
                              <Check />
                            </Menu.ItemIndicator>
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioGroup>
                    </>
                  )}
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          </>,
          tools,
        )}
      {(filtered || group || input || bot) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {bot && (
            <Button variant="outline" size="sm" onClick={() => setBot("")}>
              {bots.find((b) => b.id === bot)?.name}
              <X />
            </Button>
          )}
          {group && (
            <Button variant="outline" className="max-w-full" size="sm" onClick={() => setGroup("")}>
              <span className="truncate">{chosen ? groupName(chosen, tr) : group}</span>
              <X />
            </Button>
          )}
          {filtered && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (initial) history.replaceState(null, "", "/reviews");
                setFilter(tabs[kind][0]);
              }}
            >
              {labels[filter]}
              <X />
            </Button>
          )}
          {input && (
            <Button variant="outline" size="sm" className="max-w-full" onClick={() => setInput("")}>
              <Search />
              <span className="truncate">{input}</span>
              <X />
            </Button>
          )}
        </div>
      )}
      {kind === "reviews" && ["pending", "priority"].includes(filter) && (
        <p className="mt-3 text-sm text-muted-foreground">
          {tr("置信度达 90% 或同一成员在该群有多条待审消息时优先显示。")}
        </p>
      )}
      {error ? (
        <Empty text={error} />
      ) : !rows ? (
        <Loading />
      ) : !rows.length ? (
        <Empty text={query ? tr("没有匹配的结果") : tr("暂无记录")} icon={CheckCheck} />
      ) : (
        rows.map((item, i) => {
          const open = item === selected;
          const label = day(item.sent);
          const record = open && current ? current : item;
          return (
            <Fragment key={item.id ?? [item.scope, item.mid, item.sender].join(":")}>
              {(!i || label !== day(rows[i - 1].sent)) && <h2 className="section-label">{label}</h2>}
              <article
                ref={open ? expanded : undefined}
                className={cn("record scroll-mt-3", open && "expanded")}
              >
                <button
                  className="group flex w-full items-start gap-3 text-left"
                  aria-expanded={open}
                  onClick={() => setSelected(open ? undefined : item)}
                >
                  <GroupAvatar group={messageSource(item).group} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <b
                        className={cn(
                          "mr-auto group-hover:text-primary",
                          open ? "text-[17px] [overflow-wrap:anywhere]" : "truncate text-base",
                        )}
                      >
                        {record.nickname || record.title}
                      </b>
                      {messageSource(record).discord && (
                        <span className="text-xs font-medium text-indigo-500 dark:text-indigo-300">
                          Discord
                        </span>
                      )}
                      {item.repeats && ((item.confidence ?? 0) >= 0.9 || item.repeats > 1) ? (
                        <span className="shrink-0 text-xs font-medium text-orange-700 dark:text-orange-300">
                          {tr("优先")}
                          {item.repeats > 1 && " × " + item.repeats}
                        </span>
                      ) : null}
                      {!!item.overdue && (
                        <span className="shrink-0 text-xs text-orange-600">{tr("已超时")}</span>
                      )}
                      {record.state &&
                        !item.overdue &&
                        (kind !== "reviews" || (record.state !== filter && filter !== "priority")) && (
                          <Status value={record.state} />
                        )}
                      <time>{new Date(item.sent * 1000).toTimeString().slice(0, 5)}</time>
                      {
                        <ChevronRight
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform",
                            open && "rotate-90",
                          )}
                        />
                      }
                    </span>
                    {bots.length > 1 && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {bots.find((b) => b.id === scopeBot(record.scope))?.name ||
                          scopeBot(record.scope)}
                      </span>
                    )}
                    <ReviewIdentity item={record} />
                    {!open && (
                      <span className="block truncate pr-5 text-muted-foreground">
                        {kind === "reviews" ? (
                          item.body || tr("原文已过保留期")
                        ) : (
                          <>
                            {memberLabel(item.actor,item.sender)}
                            {item.topic != null && " · #" + item.topic}
                            {item.body && " · " + item.body}
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </button>
                {open &&
                  (active && detailError ? (
                    <Empty text={detailError} />
                  ) : current ? (
                    <Detail
                      item={current}
                      onChange={() => {
                        setSelected(undefined);
                        refresh();
                      }}
                    />
                  ) : (
                    <Loading />
                  ))}
              </article>
            </Fragment>
          );
        })
      )}
      {more && (
        <Button variant="ghost" className="my-3 w-full text-primary" loading={loading} onClick={loadMore}>
          {loading ? tr("正在加载…") : tr("加载更多")}
        </Button>
      )}
    </div>
  );
}
