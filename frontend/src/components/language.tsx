import { tr } from "@/lib/i18n";
import { Languages } from "lucide-react";
import { preference } from "@/lib/i18n";

export function Language() {
  return (
    <label className="flex items-center gap-3 py-3">
      <Languages className="size-5 text-primary" />
      {tr("界面语言")}
      <select
        aria-label={tr("界面语言")}
        className="ml-auto min-h-10 max-w-[60%] rounded-lg bg-input px-3 text-sm"
        value={preference}
        onChange={(event) => {
          localStorage.setItem("language", event.target.value);
          location.reload();
        }}
      >
        <option value="auto">{tr("跟随系统")}</option>
        <option value="zh">简体中文</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}
