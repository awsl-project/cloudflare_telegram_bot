import { ArrowLeft, ArrowUpRight, Bot, CornerUpLeft, Flag, ShieldAlert, UserRound } from "lucide-react";
import { toast } from "sonner";
import { api, type Item, states, score, date } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DeleteDialog } from "@/components/delete-dialog";
import { Status, useTask } from "@/components/common";

export function itemName(item: Item) {
  if (item.risk) return item.risk === "scam" ? "疑似诈骗" : "疑似广告";
  return item.sender === "Bot" ? "机器人" : String(item.sender);
}
export function Avatar({ item }: { item: Item }) {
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

export function Detail({
  item,
  onBack,
  onChange,
}: {
  item: Item;
  onBack: () => void;
  onChange: () => void;
}) {
  const { busy, run } = useTask();
  const chat = item.scope.split(":")[1];
  const jump =
    /^-100\d+$/.test(chat) && item.mid ? "https://t.me/c/" + chat.slice(4) + "/" + item.mid : null;
  function decide(action: string, version?: string, ban?: boolean) {
    void run(async () => {
      await api("reviews/" + item.id, "POST", { action, version, ban });
      if (action === "deleted") toast.success(ban ? "已删除消息并封禁用户" : "已删除消息");
      else toast.success(action === "mistake" ? "已标记为误报" : "已忽略");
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
              {item.topic != null && `话题 #${item.topic} · `}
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
              {itemName(item)} · {score(item)}
            </h3>
            <p className="[overflow-wrap:anywhere]">{item.reason}</p>
          </section>
        )}
        {!!item.context?.length && (
          <>
            <h3 className="mb-2 text-sm font-semibold">同话题的此前消息</h3>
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
                  : states[item.state]}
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
          <DeleteDialog
            item={item}
            busy={busy}
            onDelete={(version, ban) => decide("deleted", version, ban)}
          />
        </footer>
      )}
    </div>
  );
}
