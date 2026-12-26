import { ArrowUpRight, Check, CornerUpLeft, Flag, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { api, type Item, states, score, date, messageId } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { DeleteDialog } from "@/components/delete-dialog";
import { useTask } from "@/components/common";

export function Detail({ item, onChange }: { item: Item; onChange: () => void }) {
  const { busy, run } = useTask();
  const [platform, chat, channel] = item.scope.split(":");
  const discord = platform === "discord";
  const mid = messageId(item.mid);
  const jump = discord
    ? "https://discord.com/channels/" + chat + "/" + channel + "/" + mid
    : /^-100\d+$/.test(chat) && mid
      ? "https://t.me/c/" + chat.slice(4) + "/" + mid
      : null;
  function decide(action: string, version?: string, ban?: boolean) {
    void run(async () => {
      await api("reviews/" + item.id, "POST", { action, version, ban });
      if (action === "deleted") toast.success(ban ? "已删除消息并封禁用户" : "已删除消息");
      else toast.success(action === "mistake" ? "已标记为误报" : "已忽略");
      onChange();
    });
  }
  return (
    <div className="mt-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere] sm:mt-0 sm:ml-11">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {item.risk && (
          <span className="inline-flex items-center gap-1 font-medium text-orange-600 dark:text-orange-400">
            <ShieldAlert size={15} /> {item.risk === "scam" ? "疑似诈骗" : "疑似广告"} · {score(item)}
          </span>
        )}
        {item.nickname && !discord && item.title !== item.nickname && (
          <span title={item.scope}>{item.title}</span>
        )}
        <span>{item.sender === "Bot" ? "机器人" : item.sender}</span>
        {item.topic != null && <span>话题 #{item.topic}</span>}
        {jump && item.state !== "deleted" ? (
          <a
            className="ml-auto inline-flex items-center gap-1 text-primary"
            href={jump}
            target="_blank"
            rel="noopener noreferrer"
          >
            原消息{!discord && " #" + mid} <ArrowUpRight size={14} />
          </a>
        ) : (
          <span>{mid ? "消息 #" + mid : "无关联消息"}</span>
        )}
      </div>
      {item.reply && (
        <div className="mt-3 flex gap-2 border-l-2 border-primary pl-3">
          <CornerUpLeft className="size-4 shrink-0" />
          <p>
            回复 #{item.reply}
            {item.quote && " · " + item.quote}
          </p>
        </div>
      )}
      {item.body ? (
        <p className="my-3 text-[15px] leading-7 whitespace-pre-wrap text-foreground sm:text-base">
          {item.body}
        </p>
      ) : (
        item.risk && <p className="my-3">原文已过保留期</p>
      )}
      {item.reason && (
        <details className="my-2 leading-5">
          <summary className="cursor-pointer">判断依据</summary>
          <p className="mt-1">{item.reason}</p>
        </details>
      )}
      {!!item.context?.length && (
        <details open>
          <summary className="cursor-pointer">消息上下文</summary>
          {item.context.map((m) => (
            <div key={m.mid} className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span>{m.sender}</span>
              <p className="line-clamp-4 min-w-0 flex-1 text-foreground/80">{m.body}</p>
              <time className="ml-auto hidden sm:block">{date(m.sent)}</time>
            </div>
          ))}
        </details>
      )}
      {!item.risk && item.state && !item.body && (
        <p className="mt-3 text-sm text-foreground">
          {item.state === "verified"
            ? "已完成验证，可以发言。"
            : item.state === "pending"
              ? "等待新成员本人点击群内的验证按钮。"
              : states[item.state]}
        </p>
      )}
      {item.risk && item.state === "pending" && (
        <footer className="record-actions text-foreground">
          <Button disabled={busy} variant="ghost" onClick={() => decide("mistake")}>
            <Flag />
            误报
          </Button>
          <DeleteDialog
            item={item}
            busy={busy}
            onDelete={(version, ban) => decide("deleted", version, ban)}
          />
          <Button disabled={busy} onClick={() => decide("ignored")}>
            <Check />
            忽略
          </Button>
        </footer>
      )}
    </div>
  );
}
