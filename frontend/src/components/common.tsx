import { tr } from "@/lib/i18n";
import { useState, type ReactNode } from "react";
import { Inbox, LoaderCircle, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { states } from "@/lib/api";
import { cn } from "@/lib/utils";

export function IconButton({
  label,
  icon: Icon,
  onClick,
  busy = false,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} onClick={onClick} disabled={busy}>
          <Icon className={cn("size-[18px]", busy && "animate-spin")} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function Confirm({
  children,
  title,
  description,
  action,
  danger,
  onConfirm,
}: {
  children: ReactNode;
  title: string;
  description: string;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("取消")}</AlertDialogCancel>
          <AlertDialogAction variant={danger ? "destructive" : "default"} onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function useTask() {
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}
export function Status({ value }: { value?: string }) {
  if (!value) return null;
  return (
    <Badge
      variant="secondary"
      className={cn(
        "rounded-full font-medium",
        value === "pending" && "bg-amber-500/12 text-amber-800 dark:text-amber-300",
        value === "verified" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      )}
    >
      {states()[value] || value}
    </Badge>
  );
}
export function Empty({ text, icon: Icon = Inbox }: { text: string; icon?: LucideIcon }) {
  return (
    <div className="grid place-items-center gap-3 py-14 text-sm text-muted-foreground">
      <Icon className="size-8 opacity-60" strokeWidth={1.35} />
      {text}
    </div>
  );
}
export function Loading() {
  return (
    <div className="grid min-h-48 place-items-center">
      <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-label={tr("加载中")} />
    </div>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-[17px] font-semibold tracking-tight", className)}>
      <img src="/icon.svg" alt="" className="size-9 shrink-0" />
      <span>Bot Console</span>
    </span>
  );
}
