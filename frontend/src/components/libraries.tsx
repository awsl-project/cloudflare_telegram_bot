import { useState } from "react";
import { Tabs } from "radix-ui";
import { BookOpen, Check, ChevronRight, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { libraryLimits, refreshDays, type Library, type Summary } from "../../../shared/admin";
import { libraryTargets } from "../../../shared/groups";
import { tr } from "@/lib/i18n";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { GroupAvatar } from "@/components/group-avatar";
import { Confirm, Empty, useTask } from "@/components/common";

const blank: Library = { name: "", repo: "", branch: "main", docs: "", wiki: "", groups: [] };

export function Libraries({ summary, refresh }: { summary: Summary; refresh: () => Promise<void> }) {
  const { libraries } = summary.settings;
  const targets = libraryTargets(summary.groups, tr);
  const [draft, setDraft] = useState<Library>();
  const [tab, setTab] = useState("source");
  const [error, setError] = useState("");
  const [priorGroups, setPriorGroups] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const { busy, pending, run } = useTask();

  function edit(lib: Library, view = "source") {
    setTab(view);
    setDraft(lib);
    setPriorGroups([]);
    setError("");
  }

  const selected = draft && draft.groups !== "all" ? draft.groups : [];
  const global = draft?.groups === "all";
  const original = draft?.id ? libraries.find((lib) => lib.id === draft.id) : blank;
  const changed = JSON.stringify(draft) !== JSON.stringify(original);
  const legacy = selected.filter((key) => !targets.some((t) => t.key === key));
  const search = query.trim().toLowerCase();
  const results = libraries.filter((lib) =>
    [lib.name, lib.repo].some((v) => v.toLowerCase().includes(search)),
  );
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
    }, "sync");

  function invalid(message: string) {
    setTab("source");
    setError(message);
  }

  function save(remove = false) {
    if (!draft) return;
    if (!remove && (!draft.name.trim() || !draft.repo.trim() || !draft.branch.trim()))
      return invalid(tr("请填写知识库名称、仓库和分支"));
    if (!remove && libraries.some((l) => l.id !== draft.id && l.name === draft.name.trim()))
      return invalid(tr("知识库名称不能重复"));
    const next = remove
      ? libraries.filter((l) => l.id !== draft.id)
      : draft.id
        ? libraries.map((l) => (l.id === draft.id ? draft : l))
        : [...libraries, draft];
    return run(
      async () => {
        setError("");
        try {
          await api("settings", "POST", { libraries: next });
          await refresh();
        } catch (e) {
          return setError((e as Error).message);
        }
        setDraft(undefined);
        if (!draft.id) setQuery("");
        toast.success(remove ? tr("知识库已移除") : tr("设置已保存"));
      },
      remove ? "remove" : "save",
    );
  }

  function field(key: keyof typeof libraryLimits, label: string, placeholder: string) {
    if (!draft) return null;
    return (
      <label className="sheet-field">
        {label}
        <Input
          spellCheck={false}
          maxLength={libraryLimits[key]}
          value={draft[key]}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={placeholder}
          onChange={(e) => {
            setError("");
            setDraft({ ...draft, [key]: e.target.value });
          }}
        />
      </label>
    );
  }

  return (
    <div className="wrap manage">
      <div className="flex items-center justify-between gap-2">
        <h1>{tr("共享知识库")}</h1>
        <Button
          className="max-sm:size-11 max-sm:p-0"
          aria-label={tr("添加知识库")}
          disabled={busy}
          onClick={() => edit(blank)}
        >
          <Plus />
          <span className="max-sm:sr-only">{tr("添加知识库")}</span>
        </Button>
      </div>
      <p className="lead">{tr("选择知识库，编辑资料来源或分配给 Telegram 群和 Discord 服务器。")}</p>
      {(libraries.length > 4 || query) && (
        <div className="relative mb-4">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label={tr("搜索知识库或仓库")}
            placeholder={tr("搜索知识库或仓库")}
            className="pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      <div className="setting-group">
        {results.map((lib) => {
          const names =
            lib.groups === "all"
              ? []
              : lib.groups.map((key) => targets.find((t) => t.key === key)?.name || tr("原频道授权"));
          const scope =
            lib.groups === "all"
              ? tr("全局")
              : names.length > 1
                ? tr("已分配 {0} 处", names.length)
                : names[0] || tr("未分配");
          return (
            <div
              key={lib.id}
              className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch max-sm:gap-0"
            >
              <button className="bot-row min-w-0 flex-1 text-left" disabled={busy} onClick={() => edit(lib)}>
                <span className="app-icon size-10 rounded-xl bg-orange-500">
                  <BookOpen className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <b className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{lib.name}</b>
                  <span className="block truncate text-sm text-muted-foreground">
                    {lib.name === lib.repo ? lib.branch + (lib.docs ? " / " + lib.docs : "") : lib.repo}
                  </span>
                </span>
                <ChevronRight />
              </button>
              <button
                className="flex min-h-11 min-w-0 items-center gap-2 text-sm text-primary max-sm:ml-[52px] max-sm:justify-between max-sm:border-t sm:ml-4 sm:max-w-[38%] sm:pl-4 sm:hover:underline"
                aria-label={tr("可用范围") + " · " + lib.name + " · " + scope}
                disabled={busy}
                onClick={() => edit(lib, "access")}
              >
                <span className="shrink-0">{tr("可用范围")}</span>
                <span className="truncate text-muted-foreground">{scope}</span>
                <ChevronRight className="size-4 shrink-0" />
              </button>
            </div>
          );
        })}
        {!results.length && (
          <Empty
            icon={BookOpen}
            text={search ? tr("没有匹配的知识库") : tr("添加公开 GitHub 仓库，供机器人检索文档和 Issues。")}
          />
        )}
      </div>
      {libraries.some((lib) => lib.wiki) && (
        <>
          <div className="setting-group mt-6">
            <button
              className="bot-row w-full text-primary"
              aria-busy={pending === "sync"}
              disabled={busy}
              onClick={sync}
            >
              <RefreshCw size={18} className={pending === "sync" ? "animate-spin" : ""} />
              <span>{tr("同步文档")}</span>
            </button>
          </div>
          <p className="footnote">{tr("每 {0} 天自动同步文档。", refreshDays)}</p>
        </>
      )}
      <Sheet
        open={!!draft}
        onOpenChange={(open) => {
          if (!open && !busy) setDraft(undefined);
        }}
      >
        {draft && (
          <SheetContent side="editor" showCloseButton={false} aria-describedby={undefined}>
            <SheetTitle className="sheet-title">
              <span className="app-icon size-8 rounded-[9px] bg-orange-500">
                <BookOpen />
              </span>
              {draft.id ? tr("编辑知识库") : tr("新知识库")}
            </SheetTitle>
            <Tabs.Root className="flex h-[520px] min-h-0 flex-col" value={tab} onValueChange={setTab}>
              <Tabs.List className="segments mx-4 shrink-0 sm:mx-6" inert={busy} aria-label={tr("知识库")}>
                <Tabs.Trigger value="source">{tr("资料来源")}</Tabs.Trigger>
                <Tabs.Trigger value="access">
                  {tr("可用范围")} · {global ? tr("全局") : selected.length}
                </Tabs.Trigger>
              </Tabs.List>
              {error && (
                <p role="alert" className="px-6 pt-3 text-sm text-destructive">
                  {error}
                </p>
              )}
              <Tabs.Content value="source" className="sheet-body" inert={busy}>
                <div className="setting-group">
                  {field("name", tr("名称"), tr("例如，部署指南"))}
                  {field("repo", tr("GitHub 仓库"), "owner/repository")}
                  {field("branch", tr("分支"), "main")}
                </div>
                <div className="setting-group mt-4">
                  {field("docs", tr("文档目录"), tr("留空使用仓库根目录"))}
                  {field("wiki", tr("文档公开地址"), "https://docs.example.com/")}
                </div>
                <p className="footnote">{tr("不填写文档公开地址时，仅检索 GitHub Issues。")}</p>
              </Tabs.Content>
              <Tabs.Content value="access" className="sheet-body" inert={busy}>
                <div className="setting-group">
                  <label className="setting-row cursor-pointer">
                    {tr("所有群组和服务器")}
                    <input
                      type="checkbox"
                      role="switch"
                      className="switch"
                      checked={global}
                      onChange={() => {
                        if (!global) setPriorGroups(selected);
                        setDraft({ ...draft, groups: global ? priorGroups : "all" });
                      }}
                    />
                  </label>
                </div>
                <p className="footnote">
                  {global
                    ? tr("包括以后加入的群组和服务器。")
                    : selected.length
                      ? tr("已分配 {0} 处", selected.length)
                      : tr("可以先保存知识库，稍后再分配。")}
                </p>
                {!global &&
                  (["telegram", "discord"] as const).map((platform) => {
                    const list = targets.filter((t) => t.group.platform === platform);
                    if (!list.length) return null;
                    return (
                      <section key={platform}>
                        <h3 className="section-label">
                          {platform === "telegram" ? tr("Telegram 群组") : tr("Discord 服务器")}
                        </h3>
                        <div className="setting-group">
                          {list.map(({ key, group, name, count }) => {
                            const checked = selected.includes(key);
                            return (
                              <label
                                className="flex min-h-14 cursor-pointer items-center gap-3 py-2"
                                key={key}
                              >
                                <GroupAvatar group={key} size={32} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate">{name}</span>
                                  <span className="block truncate text-xs text-muted-foreground">
                                    {platform === "telegram"
                                      ? group.id
                                      : [group.discordName, tr("{0} 个频道", count)]
                                          .filter(Boolean)
                                          .join(" · ")}
                                  </span>
                                </span>
                                <input
                                  aria-label={name}
                                  type="checkbox"
                                  className="peer sr-only"
                                  checked={checked}
                                  onChange={() =>
                                    setDraft({
                                      ...draft,
                                      groups: checked
                                        ? selected.filter((k) => k !== key)
                                        : [...selected.filter((k) => !k.startsWith(key + ":")), key],
                                    })
                                  }
                                />
                                <span className="choice">
                                  <Check />
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        {platform === "telegram" && (
                          <p className="footnote">{tr("Telegram 还需在 Bot 的知识库页面授权。")}</p>
                        )}
                      </section>
                    );
                  })}
                {!!legacy.length && (
                  <div className="setting-group mt-5">
                    {legacy.map((key) => (
                      <div key={key} className="setting-row">
                        <div>
                          <h3>{tr("原频道授权")}</h3>
                          <p className="break-all">{key}</p>
                        </div>
                        <Button
                          variant="ghost"
                          onClick={() => setDraft({ ...draft, groups: selected.filter((k) => k !== key) })}
                        >
                          {tr("移除")}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Tabs.Content>
            </Tabs.Root>
            <div className="sheet-actions">
              {draft.id && (
                <Confirm
                  title={tr("移除知识库")}
                  description={tr("将取消此知识库的全部授权，不会删除 GitHub 仓库。")}
                  action={tr("移除")}
                  danger
                  onConfirm={() => save(true)}
                >
                  <Button
                    size="icon"
                    variant="ghost"
                    className="mr-auto text-destructive"
                    disabled={busy}
                    aria-label={tr("移除知识库")}
                  >
                    <Trash2 />
                  </Button>
                </Confirm>
              )}
              <Button variant="secondary" disabled={busy} onClick={() => setDraft(undefined)}>
                {tr("取消")}
              </Button>
              <Button
                loading={pending === "save"}
                disabled={busy || !changed}
                onClick={() => save()}
              >
                {tr("保存")}
              </Button>
            </div>
          </SheetContent>
        )}
      </Sheet>
    </div>
  );
}
