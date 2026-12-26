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
import { toast } from "sonner";
import { api, type Item, type Summary, states, date, groupName } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GroupAvatar } from "@/components/group-avatar";
import { Detail } from "@/components/record-detail";
import { Empty, Status, Loading } from "@/components/common";

const tabs = {
  reviews: ["pending", "deleted", "ignored", "mistake", "all"],
  verification: ["all", "pending", "verified", "cancelled"],
  messages: ["all", "human", "bot"],
};
const labels = { ...states, all: "全部", human: "群成员", bot: "机器人回复" } as Record<string, string>;
function day(sent: number) {
  const date = new Date(sent * 1000);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "今天";
  today.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "昨天";
  return date.toLocaleDateString("zh-CN");
}

type Props = {
  groups: Summary["groups"];
  tools: HTMLDivElement | null;
  kind: keyof typeof tabs;
  title: string;
  version: number;
  id?: string;
  initial?: string;
  refresh: () => void;
};
export function Inbox({ groups, tools, kind, title, version, id, initial, refresh }: Props) {
  const [filter, setFilter] = useState(initial || tabs[kind][0]);
  const [group, setGroup] = useState("");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Item[]>();
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<Item>();
  const [detail, setDetail] = useState<Item>();
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [loading, setLoading] = useState(false);
  const expanded = useRef<HTMLElement>(null);
  const params = new URLSearchParams({
    q: query,
    [kind === "messages" ? "author" : "state"]: filter === "all" ? "" : filter,
  });
  if (group) params.set("group", group);
  const url = "list/" + kind + "?" + params;
  const seq = useRef(0);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 240);
    return () => clearTimeout(timer);
  }, [input]);
  useLayoutEffect(() => {
    if (id) return;
    const n = ++seq.current;
    setError("");
    setRows(undefined);
    setMore(false);
    setLoading(false);
    setSelected(undefined);
    document.querySelector("main")?.scrollTo(0, 0);
    api<Item[]>(url)
      .then((data) => {
        if (n !== seq.current) return;
        setRows(data.slice(0, 50));
        setMore(data.length > 50);
        setSelected(data[0]);
      })
      .catch((e) => {
        if (n === seq.current) setError(e.message);
      });
    return () => {
      seq.current++;
    };
  }, [url, version, id]);
  useLayoutEffect(() => {
    const row = expanded.current;
    if (!row) return;
    const { top, bottom } = row.getBoundingClientRect();
    if (top < 64 || bottom > window.innerHeight - 90) row.scrollIntoView({ block: "start" });
  }, [selected, detail]);
  const active = id || (selected?.state === "pending" ? selected.id : undefined);
  useEffect(() => {
    setDetailError("");
    setDetail(undefined);
    if (!active) return;
    let fresh = true;
    api<Item>("reviews/" + active)
      .then((data) => {
        if (fresh) setDetail(data);
      })
      .catch((e) => {
        if (fresh) setDetailError(e.message);
      });
    return () => {
      fresh = false;
    };
  }, [active, version]);
  async function loadMore() {
    if (!rows || loading) return;
    const n = seq.current;
    setLoading(true);
    try {
      const data = await api<Item[]>(url + "&offset=" + rows.length);
      if (n !== seq.current) return;
      setRows([...rows, ...data.slice(0, 50)]);
      setMore(data.length > 50);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }
  if (id) {
    return (
      <div className="wrap">
        <Button asChild variant="ghost" className="mb-4 text-primary">
          <a href="#reviews">
            <ArrowLeft />
            返回消息审核
          </a>
        </Button>
        {detailError ? (
          <Empty text={detailError} />
        ) : !detail ? (
          <Loading />
        ) : (
          <article className="record expanded">
            <h1 className="flex items-center gap-3 text-lg tracking-normal text-foreground [overflow-wrap:anywhere]">
              <GroupAvatar group={detail.scope.split(":").at(-1)!} size={32} />
              {detail.nickname || detail.title}
            </h1>
            <div className="my-2 flex items-center gap-3 sm:ml-11">
              <Status value={detail.state} />
              <time>{date(detail.sent)}</time>
            </div>
            <Detail
              item={detail}
              onChange={() => {
                location.hash = "reviews";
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
  const choices = groups.filter((g) => kind !== "verification" || g.platform === "telegram");
  const chosen = choices.find((g) => g.platform + ":" + g.id === group);
  const heading = kind === "reviews" && !filtered ? "全部待审" : title;
  const current = active ? (detail?.id === active ? detail : undefined) : selected;
  return (
    <div className="wrap">
      <h1 className="flex justify-between gap-3">
        {heading}
        {rows && (
          <span className="font-semibold tabular-nums">
            {rows.length}
            {more && "+"}
          </span>
        )}
      </h1>
      {tools &&
        createPortal(
          <>
            <div className="stepper">
              <Button
                size="icon"
                variant="ghost"
                aria-label="上一条"
                disabled={index < 1}
                onClick={() => setSelected(rows?.[index - 1])}
              >
                <ChevronUp />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="下一条"
                disabled={!rows || index + 1 >= rows.length}
                onClick={() => setSelected(rows?.[index + 1])}
              >
                <ChevronDown />
              </Button>
            </div>
            <Popover.Root>
              <Popover.Trigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={"搜索" + title}
                  className={cn(input && "text-primary")}
                >
                  <Search />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content className="action-menu w-72 max-w-[90vw]" sideOffset={8} align="end">
                  <Input
                    aria-label={"搜索" + title}
                    placeholder={"搜索" + title}
                    value={input}
                    className="rounded-full border-none pr-10"
                    onChange={(e) => setInput(e.target.value)}
                  />
                  {input && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="absolute right-2 top-2"
                      aria-label="清空搜索"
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
                  className={cn((filtered || group) && "text-primary")}
                  aria-label="筛选"
                >
                  <ListFilter />
                </Button>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content
                  align="end"
                  sideOffset={8}
                  className="action-menu max-h-[min(70dvh,var(--radix-dropdown-menu-content-available-height))] max-w-[min(85vw,330px)] overflow-y-auto"
                >
                  <Menu.Label className="px-3 py-1.5 text-xs text-muted-foreground">
                    {kind === "messages" ? "发送者" : "状态"}
                  </Menu.Label>
                  <Menu.RadioGroup
                    value={filter}
                    onValueChange={(value) => {
                      if (initial) history.replaceState(null, "", "#reviews");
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
                        群组与频道
                      </Menu.Label>
                      <Menu.RadioGroup value={group} onValueChange={setGroup}>
                        <Menu.RadioItem value="">
                          全部群组
                          <Menu.ItemIndicator className="ml-auto text-primary">
                            <Check />
                          </Menu.ItemIndicator>
                        </Menu.RadioItem>
                        {choices.map((g) => (
                          <Menu.RadioItem
                            value={g.platform + ":" + g.id}
                            key={g.platform + ":" + g.id}
                            aria-label={groupName(g)}
                            title={g.id}
                          >
                            <GroupAvatar group={g.id} size={20} />
                            <span className="truncate">{groupName(g)}</span>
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
      {(filtered || group || input) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {group && (
            <Button variant="outline" className="max-w-full" size="sm" onClick={() => setGroup("")}>
              <span className="truncate">{chosen ? groupName(chosen) : group}</span>
              <X />
            </Button>
          )}
          {filtered && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (initial) history.replaceState(null, "", "#reviews");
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
      {error ? (
        <Empty text={error} />
      ) : !rows ? (
        <Loading />
      ) : !rows.length ? (
        <Empty text={query ? "没有匹配的结果" : "暂无记录"} icon={CheckCheck} />
      ) : (
        rows.map((item, i) => {
          const open = item === selected;
          const label = day(item.sent);
          const record = open && current ? current : item;
          return (
            <Fragment key={item.id ?? [item.scope, item.mid, item.sender].join(":")}>
              {(!i || label !== day(rows[i - 1].sent)) && <h2 className="mt-5 mb-2">{label}</h2>}
              <article
                ref={open ? expanded : undefined}
                className={cn("record scroll-mt-3", open && "expanded")}
              >
                <button
                  className="group flex w-full items-start gap-3 text-left"
                  aria-expanded={open}
                  onClick={() => setSelected(open ? undefined : item)}
                >
                  <GroupAvatar group={item.scope.split(":").at(-1)!} size={open ? 32 : 28} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <b
                        className={cn(
                          "mr-auto group-hover:text-primary",
                          open ? "text-[17px] [overflow-wrap:anywhere]" : "truncate text-[15px]",
                        )}
                      >
                        {record.nickname || record.title}
                      </b>
                      {record.scope.startsWith("discord:") && (
                        <span className="text-xs font-medium text-indigo-500 dark:text-indigo-300">
                          Discord
                        </span>
                      )}
                      {record.state && (kind !== "reviews" || record.state !== filter) && (
                        <Status value={record.state} />
                      )}
                      <time>{new Date(item.sent * 1000).toTimeString().slice(0, 5)}</time>
                      {!open && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />}
                    </span>
                    {!open && (
                      <span className="block truncate pr-5 text-muted-foreground">
                        {kind === "reviews" ? (
                          item.body || "原文已过保留期"
                        ) : (
                          <>
                            {item.sender === "Bot" ? "机器人" : item.sender}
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
        <Button variant="ghost" className="my-3 w-full text-primary" disabled={loading} onClick={loadMore}>
          {loading ? "正在加载…" : "加载更多"}
        </Button>
      )}
    </div>
  );
}
