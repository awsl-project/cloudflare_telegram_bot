import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { CheckCheck, ChevronRight, Search, X } from "lucide-react";
import { toast } from "sonner";
import { api, type Item, states, score, date } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, Detail, itemName } from "@/components/record-detail";
import { Empty, Status, Loading } from "@/components/common";

const tabs = {
  reviews: ["pending", "deleted", "ignored", "mistake", "all"],
  verification: ["all", "pending", "verified", "cancelled"],
  messages: ["all", "human", "bot"],
};
const labels = { ...states, all: "全部", human: "群成员", bot: "机器人回复" } as Record<string, string>;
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
                    <b className="truncate">
                      {itemName(item)}
                      {item.risk && " · " + score(item)}
                    </b>
                    <time>{date(item.sent)}</time>
                  </div>
                  {item.body && (
                    <p className="my-1.5 truncate text-sm text-muted-foreground">{item.body}</p>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <span className="mr-auto truncate text-xs text-muted-foreground">
                      {item.risk && item.sender + " · "}
                      {item.topic != null && `#${item.topic} · `}
                      {item.title}
                    </span>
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
