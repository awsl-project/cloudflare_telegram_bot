import { tr } from "@/lib/i18n";
import { ReviewIdentity } from "@/components/review-identity";
import { messageSource } from "../../../shared/groups";
import { useState } from "react";
import { Check, Trash2 } from "lucide-react";
import type { Item } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";

function Option({
  label,
  checked,
  disabled,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 py-3 has-disabled:cursor-default">
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="grid size-5 shrink-0 place-items-center rounded-full border border-muted-foreground text-transparent peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-50">
        <Check size={14} strokeWidth={3} />
      </span>
      <span className="min-w-0 text-sm font-medium break-words peer-disabled:text-muted-foreground">
        {label}
        {hint && (
          <span className="mt-1 block text-xs leading-5 font-normal text-muted-foreground">{hint}</span>
        )}
      </span>
    </label>
  );
}

export function DeleteDialog({
  item,
  busy,
  onDelete,
}: {
  item: Item;
  busy: boolean;
  onDelete: (version?: string, ban?: boolean) => void;
}) {
  const [current, setCurrent] = useState(true);
  const [all, setAll] = useState(!!item.removal);
  const [ban, setBan] = useState(!!item.removal?.canBan);
  const { discord, id } = messageSource(item);
  const { removal } = item;
  const count = all || ban ? removal?.count : 1;
  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (!open) return;
        setCurrent(true);
        setAll(!!removal);
        setBan(!!removal?.canBan);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button disabled={busy} variant="ghost" className="text-destructive hover:text-destructive">
          <Trash2 />
          {tr("删除")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[90dvh] gap-3 overflow-y-auto sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {ban ? tr("删除消息并封禁用户") : tr("删除 {0} 条消息", count ?? 1)}
          </AlertDialogTitle>
          <AlertDialogDescription className="break-all [&>span]:justify-center">
            {item.nickname || item.title} · #{id}
            <ReviewIdentity item={item} />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="divide-y border-y">
          <Option
            label={tr("删除消息")}
            checked={current || all || ban}
            disabled={all || ban}
            onChange={setCurrent}
          />
          {!discord && (
            <>
              {" "}
              <Option
                label={tr("删除该发送者的全部消息")}
                checked={all || ban}
                disabled={ban || !removal}
                onChange={setAll}
                hint={
                  ban
                    ? tr(
                        "将删除近 48 小时内已记录的 {0} 条消息，并请求 Telegram 清理更早的发言。",
                        removal?.count ?? 1,
                      )
                    : tr("最近 48 小时内机器人记录的 {0} 条消息，包含正常发言。", removal?.count ?? 1)
                }
              />
              <Option
                label={tr("封禁用户")}
                checked={ban}
                disabled={!removal?.canBan}
                onChange={setBan}
                hint={
                  !removal?.canBan
                    ? tr("无法确认该用户的身份。")
                    : ban
                      ? tr("永久封禁，解封前无法重新加入本群。")
                      : undefined
                }
              />
            </>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("取消")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy || !(current || all || ban)}
            onClick={() => onDelete(all || ban ? removal?.version : undefined, ban)}
          >
            {ban ? tr("删除并封禁") : tr("删除")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
