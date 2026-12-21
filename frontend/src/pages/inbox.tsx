import { useEffect, useLayoutEffect, useState, useRef } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  CheckCheck,
  ChevronRight,
  CornerUpLeft,
  Flag,
  Search,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api, type Item, states, date } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Confirm, Empty, Status, Loading, useTask } from "@/components/common";

const tabs = {
  reviews: ["pending", "deleted", "ignored", "mistake", "all"],
  verification: ["all", "pending", "verified", "cancelled"],
  messages: ["all", "human", "bot"],
};
const labels = { ...states, all: "全部", human: "群成员", bot: "机器人回复" } as Record<string, string>;
function name(item: Item) {
  if (item.risk) return item.risk === "scam" ? "疑似诈骗" : "疑似广告";
  return item.sender === "Bot" ? "机器人" : String(item.sender);
}
function Avatar({ item }: { item: Item }) {
  const Icon = item.risk ? ShieldAlert : item.sender === "Bot" ? Bot : UserRound;
  return (
    <div
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground",
        item.risk && "bg-brand/10 text-primary",
        item.sender === "Bot" && "bg-blue-500/10 text-blue-500",
      )}
    >
      <Icon className="size-4.5" />
    </div>
  );
}

function Detail({ item, onBack, onChange }: { item: Item; onBack: () => void; onChange: () => void }) {
  const { busy, run } = useTask();
  const chat = item.scope.split(":")[1];
  const jump = /^-100\d+$/.test(chat) && item.mid ? "https://t.me/c/" + chat.slice(4) + "/" + item.mid : null;
  function decide(action: string) {
    void run(async () => {
      await api("reviews/" + item.id, "POST", { action });
      toast.success(action === "deleted" ? "已删除原消息" : action === "mistake" ? "已标记为误报" : "已忽略");
      onChange();
    });
  }
  return (
    <div className="flex h-full min-w-0 flex-col">
      <article className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8 xl:p-10">
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <Button size="sm" variant="ghost" className="-ml-2 md:hidden" onClick={onBack}>
            <ArrowLeft />
            返回列表
          </Button>
          <Status value={item.state} />
          <time>{date(item.sent)}</time>
          {jump && item.state !== "deleted" && (
            <a
              className="ml-auto flex items-center gap-1 text-xs font-medium text-primary"
              href={jump}
              target="_blank"
              rel="noopener noreferrer"
            >
              查看原消息 <ArrowUpRight size={14} />
            </a>
          )}
        </div>
        <h2 className="mb-5 text-[22px] leading-tight break-all">{item.title}</h2>
        <div className="mb-6 flex items-center gap-3 border-b pb-6">
          <Avatar item={item} />
          <div className="min-w-0">
            <b className="block truncate text-sm">{item.sender === "Bot" ? "机器人" : item.sender}</b>
            <span className="text-xs text-muted-foreground">
              {item.mid ? "消息 #" + item.mid : "无关联消息"}
            </span>
          </div>
        </div>
        {item.reply && (
          <div className="mb-5 flex items-start gap-2 border-l-2 border-primary bg-muted/55 p-3 text-sm text-muted-foreground">
            <CornerUpLeft className="size-4 shrink-0" />
            <p className="break-all">
              回复 #{item.reply}
              {item.quote && " · " + item.quote}
            </p>
          </div>
        )}
        {item.body ? (
          <p className="mb-8 text-[16px] leading-7 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {item.body}
          </p>
        ) : (
          item.risk && <p className="text-sm text-muted-foreground">原文已过保留期</p>
        )}
        {item.reason && (
          <section className="mb-8 rounded-lg bg-brand/6 p-4 text-sm leading-6">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-primary">
              <ShieldAlert size={16} />
              {name(item)} · 判断依据
            </h3>
            <p className="[overflow-wrap:anywhere]">{item.reason}</p>
          </section>
        )}
        {!!item.context?.length && (
          <>
            <h3 className="mb-2 text-sm font-semibold">此前群聊</h3>
            {item.context.map((m) => (
              <div key={m.mid} className="border-b py-3 text-sm">
                <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                  <span>{m.sender}</span>
                  <time>{date(m.sent)}</time>
                </div>
                <p className="line-clamp-4 [overflow-wrap:anywhere]">{m.body}</p>
              </div>
            ))}
          </>
        )}
        {!item.risk && item.state && (
          <div className="text-sm">
            <p className="mb-2 font-semibold">入群验证状态</p>
            <p className="leading-6 text-muted-foreground">
              {item.state === "verified"
                ? "已完成验证，可以发言。"
                : item.state === "pending"
                  ? "等待新成员本人点击群内的验证按钮。"
                  : labels[item.state]}
            </p>
          </div>
        )}
      </article>
      {item.risk && item.state === "pending" && (
        <footer className="actions flex flex-wrap justify-end gap-2 border-t bg-background p-4">
          <Button disabled={busy} variant="outline" onClick={() => decide("mistake")}>
            <Flag />
            误报
          </Button>
          <Button disabled={busy} variant="outline" onClick={() => decide("ignored")}>
            忽略
          </Button>
          <Confirm
            title="删除群内原消息？"
            description="机器人将从 Telegram 群聊中删除这条消息，此操作无法撤销。"
            action="确认删除"
            danger
            onConfirm={() => decide("deleted")}
          >
            <Button disabled={busy} variant="destructive">
              <Trash2 />
              删除消息
            </Button>
          </Confirm>
        </footer>
      )}
    </div>
  );
}

type Props = {
  kind: keyof typeof tabs;
  title: string;
  version: number;
  id?: string;
  initial?: string;
  refresh: () => void;
};
export function Inbox({ kind, title, version, id: link, initial, refresh }: Props) {
  const [id, setId] = useState(link);
  const [filter, setFilter] = useState(id ? "all" : initial || tabs[kind][0]);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Item[]>();
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<Item>();
  const [detail, setDetail] = useState<Item>();
  const [opening, setOpening] = useState(!!id);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [loading, setLoading] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const params = new URLSearchParams({
    q: query,
    [kind === "messages" ? "author" : "state"]: filter === "all" ? "" : filter,
  });
  const url = "list/" + kind + "?" + params;
  const seq = useRef(0);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 240);
    return () => clearTimeout(timer);
  }, [input]);
  useLayoutEffect(() => {
    const n = ++seq.current;
    setError("");
    setRows(undefined);
    setMore(false);
    setLoading(false);
    setSelected(undefined);
    setOpening(!!id);
    if (list.current) list.current.scrollTop = 0;
    api<Item[]>(url)
      .then((data) => {
        if (n !== seq.current) return;
        setRows(data.slice(0, 50));
        setMore(data.length > 50);
        setSelected(id ? data.find((r) => r.id === id) : data[0]);
      })
      .catch((e) => {
        if (n === seq.current) setError(e.message);
      });
    return () => {
      seq.current++;
    };
  }, [url, version, id]);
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
  const current = active ? (detail?.id === active ? detail : undefined) : selected;
  const back = () => {
    if (id) location.hash = "reviews";
    else setOpening(false);
  };
  const clearLink = () => {
    if (id || initial) {
      setId(undefined);
      history.replaceState(null, "", "#reviews");
    }
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn("px-5 pt-6 md:px-8", opening && "hidden md:block")}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl">{title}</h1>
          <div className="relative w-full sm:w-64">
            <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              aria-label={"搜索" + title}
              className="px-9"
              placeholder={"搜索" + title}
              value={input}
              onChange={(e) => {
                clearLink();
                setInput(e.target.value);
              }}
            />
            {input && (
              <Button
                aria-label="清空搜索"
                size="icon-sm"
                variant="ghost"
                className="absolute top-0.5 right-1"
                onClick={() => setInput("")}
              >
                <X />
              </Button>
            )}
          </div>
        </div>
        <Tabs
          className="-ml-2 overflow-x-auto pb-0.5"
          value={filter}
          onValueChange={(value) => {
            clearLink();
            setFilter(value);
          }}
        >
          <TabsList variant="line" aria-label="按状态筛选">
            {tabs[kind].map((t) => (
              <TabsTrigger className="after:bg-brand" value={t} key={t}>
                {labels[t]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <div className="flex min-h-0 flex-1 border-t">
        <div
          ref={list}
          className={cn(
            "w-full overflow-y-auto md:w-[42%] md:max-w-[440px] md:border-r",
            opening && "hidden md:block",
          )}
        >
          {error ? (
            <Empty text={error} />
          ) : !rows ? (
            <Loading />
          ) : !rows.length ? (
            <Empty text={query ? "没有匹配的结果" : "暂无记录"} icon={CheckCheck} />
          ) : (
            rows.map((item, i) => (
              <button
                key={i}
                onClick={() => {
                  if (id) {
                    location.hash = "reviews/" + item.id;
                    return;
                  }
                  setSelected(item);
                  setOpening(true);
                }}
                className={cn("entry", item === selected && "current")}
              >
                <Avatar item={item} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <b className="truncate">{name(item)}</b>
                    <time>{date(item.sent)}</time>
                  </div>
                  {item.body && <p className="my-1.5 truncate text-sm text-muted-foreground">{item.body}</p>}
                  <div className="mt-2 flex items-center gap-2">
                    <span className="mr-auto truncate text-xs text-muted-foreground">{item.title}</span>
                    <Status value={item.state} />
                    <ChevronRight className="size-4 text-muted-foreground md:hidden" />
                  </div>
                </div>
              </button>
            ))
          )}
          {more && (
            <Button variant="ghost" className="my-3 w-full" disabled={loading} onClick={loadMore}>
              {loading ? "正在加载…" : "加载更多"}
            </Button>
          )}
        </div>
        <div className={cn("min-w-0 flex-1", !opening && "hidden md:block")}>
          {detailError ? (
            <div className="text-center">
              <Empty text={detailError} />
              <Button variant="outline" onClick={back}>
                返回列表
              </Button>
            </div>
          ) : current ? (
            <Detail
              key={current.id || current.scope + current.mid + current.sender}
              item={current}
              onBack={back}
              onChange={() => {
                setSelected(undefined);
                setDetail(undefined);
                back();
                refresh();
              }}
            />
          ) : active || (!rows && !error) ? (
            <Loading />
          ) : (
            <Empty text="选择一条记录查看详情" />
          )}
        </div>
      </div>
    </div>
  );
}
