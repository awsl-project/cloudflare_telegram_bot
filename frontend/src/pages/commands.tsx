import { useEffect, useState } from "react";
import { ChevronRight, Image, Plus, RefreshCw, Text } from "lucide-react";
import { toast } from "sonner";
import { maxCommands, type Catalog, type Command } from "../../../shared/commands";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { CommandEditor } from "@/components/command-editor";
import { Empty, Loading, useTask } from "@/components/common";

export function Commands() {
  const [data, setData] = useState<Catalog>();
  const [error, setError] = useState("");
  const [index, setIndex] = useState<number | null>(null);
  const { busy, run } = useTask();
  useEffect(() => {
    api<Catalog>("commands")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  if (error) return <Empty text={error} />;
  if (!data) return <Loading />;
  const { commands, version } = data;
  function save(next: Command[]) {
    void run(async () => {
      const result = await api<Catalog & { synced: boolean }>("commands", "PUT", {
        commands: next,
        version,
      });
      setData(result);
      setIndex(null);
      if (result.synced) toast.success("已保存并同步 Telegram 菜单");
      else toast.warning("配置已保存，Telegram 菜单同步失败，请重试同步。");
    });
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
          <Button disabled={busy || commands.length >= maxCommands} onClick={() => setIndex(-1)}>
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
            onClick={() => setIndex(i)}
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
      {index !== null && (
        <CommandEditor
          commands={commands}
          index={index}
          busy={busy}
          save={save}
          close={() => setIndex(null)}
        />
      )}
    </div>
  );
}
