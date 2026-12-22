import { useEffect, useState } from "react";
import { ChevronRight, Image, Plus, RefreshCw, Text, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Catalog, Command } from "../../../src/commands/types";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Confirm, Empty, Loading, useTask } from "@/components/common";

const blank: Command = {
  command: "",
  description: "",
  enabled: true,
  url: "",
  method: "GET",
  path: "",
  passArgs: false,
  reply: "text",
};

export function Commands() {
  const [data, setData] = useState<Catalog>();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Command>();
  const [index, setIndex] = useState(-1);
  const { busy, run } = useTask();
  useEffect(() => {
    api<Catalog>("commands")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  if (error) return <Empty text={error} />;
  if (!data) return <Loading />;
  const { commands, version } = data;
  function edit(i: number) {
    setIndex(i);
    setDraft(commands[i] ?? blank);
  }
  function save(next: Command[]) {
    void run(async () => {
      const result = await api<Catalog & { synced: boolean }>("commands", "PUT", {
        commands: next,
        version,
      });
      setData(result);
      setDraft(undefined);
      if (result.synced) toast.success("已保存并同步 Telegram 菜单");
      else toast.warning("配置已保存，Telegram 菜单同步失败，请重试同步。");
    });
  }
  function submit() {
    if (!draft) return;
    if (
      ["start", "ping"].includes(draft.command) ||
      commands.some((c, i) => i !== index && c.command === draft.command)
    ) {
      toast.error("命令名重复或已被系统保留");
      return;
    }
    const next = [...commands];
    next[index < 0 ? commands.length : index] = draft;
    save(next);
  }
  return (
    <div className="wrap manage">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>命令管理</h1>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { synced } = await api<{ synced: boolean }>("commands/sync", "POST");
                if (!synced) throw new Error("未能同步菜单，请检查机器人配置");
                toast.success("Telegram 菜单已同步");
              })
            }
          >
            <RefreshCw />
            同步菜单
          </Button>
          <Button disabled={busy || commands.length >= 99} onClick={() => edit(-1)}>
            <Plus />
            新增命令
          </Button>
        </div>
      </div>
      <p className="lead">成员输入斜杠命令后，机器人请求指定的 Webhook 并回复结果。AI 无法调用这些命令。</p>
      <div className="flex items-center justify-between border-b py-3">
        <h2>Webhook 命令</h2>
        <span className="text-xs text-muted-foreground">
          已启用 {commands.filter((c) => c.enabled).length} / {commands.length}
        </span>
      </div>
      {!commands.length && <Empty text="暂无命令，点击「新增命令」连接第一个 Webhook" />}
      {commands.map((c, i) => {
        const Icon = c.reply === "photo" ? Image : Text;
        return (
          <button
            key={c.command}
            onClick={() => edit(i)}
            disabled={busy}
            className="group flex w-full items-center gap-3 border-b py-5 text-left hover:bg-accent/50 sm:gap-5 sm:px-2"
          >
            <Icon size={19} className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <b className="block truncate font-mono text-sm text-primary">/{c.command}</b>
              <span className="mt-1 block truncate text-sm">{c.description}</span>
            </span>
            <span className="hidden w-[35%] text-sm text-muted-foreground sm:block">
              <span className="block truncate">
                <b className="mr-2 font-mono text-xs">{c.method}</b>
                {new URL(c.url).hostname}
              </span>
              <span className="mt-1 block truncate text-xs">
                {c.reply === "photo" ? "图片" : "文本"} · {c.path || "原文"}
              </span>
            </span>
            <span className="flex items-center gap-2 text-xs">
              <span
                className={
                  c.enabled
                    ? "size-2 rounded-full bg-emerald-500"
                    : "size-2 rounded-full bg-muted-foreground"
                }
              />
              {c.enabled ? "已启用" : "已停用"}
            </span>
            <ChevronRight size={16} className="shrink-0 text-muted-foreground group-hover:text-primary" />
          </button>
        );
      })}
      <p className="mt-6 text-sm text-muted-foreground">
        系统保留 /start 和 /ping。保存后自动同步所有机器人的命令菜单。
      </p>
      <Sheet
        open={!!draft}
        onOpenChange={(open) => {
          if (!open && !busy) setDraft(undefined);
        }}
      >
        <SheetContent className="w-full gap-0 sm:max-w-[470px]">
          {draft && (
            <>
              <SheetHeader className="border-b px-6 py-4">
                <SheetTitle>{index < 0 ? "新增命令" : "编辑命令"}</SheetTitle>
                <SheetDescription>只填写可信的公开 HTTPS 地址，请勿在地址中放入密钥。</SheetDescription>
              </SheetHeader>
              <form
                className="flex min-h-0 flex-1 flex-col"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4 text-sm [&_input:not([type=checkbox])]:mt-2">
                  <label className="block">
                    命令名称
                    <Input
                      required
                      maxLength={32}
                      pattern="[a-z0-9_]+"
                      placeholder="weather"
                      value={draft.command}
                      onChange={(e) =>
                        setDraft({ ...draft, command: e.target.value.replace(/^\//, "").toLowerCase() })
                      }
                    />
                  </label>
                  <label className="block">
                    菜单描述
                    <Input
                      required
                      maxLength={256}
                      placeholder="查询天气"
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    Webhook 地址
                    <Input
                      type="url"
                      required
                      maxLength={2048}
                      placeholder="https://example.com/api"
                      value={draft.url}
                      onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-4 [&_select]:mt-2 [&_select]:block [&_select]:h-9 [&_select]:w-full [&_select]:rounded-md [&_select]:border [&_select]:bg-background [&_select]:px-2">
                    <label>
                      请求方法
                      <select
                        value={draft.method}
                        onChange={(e) =>
                          setDraft({ ...draft, method: e.target.value as Command["method"] })
                        }
                      >
                        <option>GET</option>
                        <option>POST</option>
                      </select>
                    </label>
                    <label>
                      回复方式
                      <select
                        value={draft.reply}
                        onChange={(e) => setDraft({ ...draft, reply: e.target.value as Command["reply"] })}
                      >
                        <option value="text">文本</option>
                        <option value="photo">图片链接转图片</option>
                      </select>
                    </label>
                  </div>
                  <label className="block">
                    JSONPath <span className="text-muted-foreground">（可选）</span>
                    <Input
                      maxLength={256}
                      className="font-mono"
                      placeholder="$.data[0].url"
                      value={draft.path}
                      onChange={(e) => setDraft({ ...draft, path: e.target.value.trim() })}
                    />
                    <span className="mt-2 block text-xs leading-5 text-muted-foreground">
                      留空使用原文，$ 读取 JSON 根值。图片需返回 HTTPS 链接。
                    </span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={draft.passArgs}
                      onChange={(e) => setDraft({ ...draft, passArgs: e.target.checked })}
                    />
                    将命令后的文字作为 args 发给 Webhook
                  </label>
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={draft.enabled}
                      onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                    />
                    启用命令
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2 border-t p-4">
                  {index >= 0 && (
                    <Confirm
                      title={`删除 /${commands[index].command}？`}
                      description="此命令将从所有机器人菜单中移除。"
                      danger
                      action="删除"
                      onConfirm={() => save(commands.filter((_, i) => i !== index))}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        className="mr-auto text-destructive"
                        disabled={busy}
                      >
                        <Trash2 />
                        删除
                      </Button>
                    </Confirm>
                  )}
                  <Button
                    type="button"
                    disabled={busy}
                    variant="outline"
                    onClick={() => setDraft(undefined)}
                  >
                    取消
                  </Button>
                  <Button disabled={busy} type="submit">
                    {busy ? "保存中…" : "保存并同步"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
