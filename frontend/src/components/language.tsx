import { Select } from "@/components/ui/select";
import { tr, preference, setLanguage, locale } from "@/lib/i18n";
import { Globe, ChevronsUpDown } from "lucide-react";

export function Language({ compact = false }: { compact?: boolean }) {
  const Control = compact ? "select" : Select;
  return (
    <label
      className={
        compact
          ? "relative flex min-h-9 max-sm:min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-[13px] font-medium hover:bg-foreground/5 focus-within:ring-2 focus-within:ring-primary"
          : "flex flex-wrap items-center gap-3 py-3"
      }
    >
      {compact ? (
        <Globe className="size-[18px] shrink-0 text-muted-foreground" />
      ) : (
        <span className="app-icon size-[30px] rounded-lg bg-blue-500">
          <Globe />
        </span>
      )}
      {compact ? (
        <>
          <span className="truncate">{locale === "zh-CN" ? "简体中文" : "English"}</span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </>
      ) : (
        tr("界面语言")
      )}
      <Control
        aria-label={tr("界面语言")}
        className={
          compact
            ? "absolute inset-0 size-full cursor-pointer opacity-0"
            : "ml-auto max-[380px]:w-full min-[380px]:max-w-[60%]"
        }
        value={preference}
        onChange={(event) => setLanguage(event.target.value)}
      >
        <option value="auto">{tr("跟随系统")}</option>
        <option value="zh">简体中文</option>
        <option value="en">English</option>
      </Control>
    </label>
  );
}
