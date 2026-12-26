import { tr } from "@/lib/i18n";
import { useState } from "react";
import { BookOpen, Check, ChevronDown, Globe2, Plus, RefreshCw, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { refreshDays, libraryLimits, type Library } from "../../../shared/admin";
import { groupKey, groupName, type Group } from "../../../shared/groups";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GroupAvatar } from "@/components/group-avatar";
import { useTask } from "@/components/common";

type Props = {
  libraries: Library[];
  groups: Group[];
  dirty: boolean;
  onChange: (value: Library[]) => void;
};

export function Libraries({ libraries, groups, dirty, onChange }: Props) {
  const [open, setOpen] = useState<number>();
  const { busy, run } = useTask();
  const sync = () =>
    run(async () => {
      const { total, remaining, failed } = await api<{ total: number; remaining: number; failed: number }>(
        "wiki/sync",
        "POST",
      );
      if (failed) return void toast.warning(tr("{0} 个知识库同步失败，请检查仓库和分支", failed));
      if (!total) return void toast.warning(tr("未找到文档，请检查目录"));
      toast.success(
        remaining
          ? tr("已同步 {0} / {1} 篇，其余文档将自动同步", total - remaining, total)
          : tr("已同步 {0} 篇文档", total),
      );
    });
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2>{tr("知识库")}</h2>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || dirty || !libraries.some((lib) => lib.wiki)}
            onClick={sync}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} />
            {tr("同步文档")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-primary"
            onClick={() => {
              setOpen(libraries.length);
              onChange([
                ...libraries,
                { name: "", repo: "", branch: "main", docs: "", wiki: "", groups: [] },
              ]);
            }}
          >
            <Plus />
            {tr("添加知识库")}
          </Button>
        </div>
      </div>
      <div className="setting-group">
        {!libraries.length && (
          <div className="py-10 text-center text-sm text-muted-foreground">
            <BookOpen className="mx-auto mb-3 size-8" />
            {tr("添加公开 GitHub 仓库，供机器人检索文档和 Issues。")}
          </div>
        )}
        {libraries.map((lib, i) => {
          const update = (patch: Partial<Library>) =>
            onChange(libraries.map((item, j) => (i === j ? { ...item, ...patch } : item)));
          const everyone = lib.groups === "all";
          const selected = lib.groups === "all" ? [] : lib.groups;
          const scope = everyone
            ? tr("全局")
            : selected.length
              ? selected
                  .map((key) => {
                    const group = groups.find((g) => groupKey(g) === key);
                    return group ? groupName(group, tr) : key;
                  })
                  .join("、")
              : tr("请选择群组");
          function field(key: keyof typeof libraryLimits, label: string, placeholder: string) {
            return (
              <label className="min-w-0 text-sm font-medium">
                {label}
                <Input
                  className="mt-2 font-normal"
                  maxLength={libraryLimits[key]}
                  value={lib[key]}
                  placeholder={placeholder}
                  onChange={(event) => update({ [key]: event.target.value })}
                />
              </label>
            );
          }
          const Icon = everyone ? Globe2 : UsersRound;
          return (
            <div key={i}>
              <button
                className="flex w-full items-center gap-3 py-4 text-left"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? undefined : i)}
              >
                <Icon className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[15px]">{lib.name || tr("新知识库")}</b>
                  <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                    {scope}
                    {lib.repo && " · " + lib.repo}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "size-4 text-muted-foreground transition-transform",
                    open === i && "rotate-180",
                  )}
                />
              </button>
              {open === i && (
                <div className="space-y-5 pb-5">
                  <div className="grid items-end gap-4 sm:grid-cols-2">
                    {field("name", tr("名称"), tr("例如，部署指南"))}
                    {field("repo", tr("GitHub 仓库"), "owner/repository")}
                    {field("branch", tr("分支"), "main")}
                    {field("docs", tr("文档目录"), tr("留空使用仓库根目录"))}
                    <div className="sm:col-span-2">
                      {field("wiki", tr("文档公开地址"), tr("留空仅检索 Issues"))}
                    </div>
                  </div>
                  <fieldset className="min-w-0">
                    <legend className="mb-2 text-sm font-medium">{tr("可用范围")}</legend>
                    <div className="segments">
                      {[tr("全局"), tr("指定群组")].map((text, index) => (
                        <button
                          key={text}
                          aria-pressed={everyone === (index === 0)}
                          onClick={() => update({ groups: index === 0 ? "all" : selected })}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                    {everyone ? (
                      <p className="mt-3 text-xs text-muted-foreground">
                        {tr("所有当前和未来加入的群组都可使用。")}
                      </p>
                    ) : (
                      <div className="mt-2 max-h-60 divide-y overflow-y-auto">
                        {groups.map((g) => {
                          const key = groupKey(g);
                          const checked = selected.includes(key);
                          return (
                            <label
                              key={key}
                              className="flex cursor-pointer items-center gap-3 py-2.5 text-sm"
                            >
                              <GroupAvatar group={g.id} size={26} />
                              <span className="min-w-0 flex-1 truncate">
                                {groupName(g, tr)}
                                <span className="block truncate text-xs text-muted-foreground">
                                  {g.platform === "discord" ? "Discord" : "Telegram"} · {g.id}
                                </span>
                              </span>
                              <input
                                type="checkbox"
                                className="peer sr-only"
                                checked={checked}
                                onChange={() =>
                                  update({
                                    groups: checked ? selected.filter((x) => x !== key) : [...selected, key],
                                  })
                                }
                              />
                              <Check className="size-5 rounded-full border border-muted-foreground p-0.5 text-transparent peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2" />
                            </label>
                          );
                        })}
                        {!groups.length && (
                          <p className="py-3 text-sm text-muted-foreground">{tr("暂无已配置的群组")}</p>
                        )}
                      </div>
                    )}
                  </fieldset>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => {
                      onChange(libraries.filter((_, j) => j !== i));
                      setOpen(undefined);
                    }}
                  >
                    {tr("移除知识库")}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        {tr("各群可以同时使用全局库和分配给它的知识库。每")} {refreshDays}{" "}
        {tr("天自动更新，保存后也可以手动同步文档。")}
      </p>
    </section>
  );
}
