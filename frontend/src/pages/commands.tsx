import { isDiscordBot } from "../../../shared/groups";
import { tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { ChevronRight, Image, Plus, RefreshCw, Text } from "lucide-react";
import { toast } from "sonner";
import { maxCommands, type Catalog, type Command } from "../../../shared/commands";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { CommandEditor } from "@/components/command-editor";
import { Confirm, Empty, Loading, useTask } from "@/components/common";

export function Commands({ id }: { id: string }) {
  const discord = isDiscordBot(id);
  const url = "commands?bot=" + id;
  const [data, setData] = useState<Catalog>();
  const [error, setError] = useState("");
  const [index, setIndex] = useState<number | null>(null);
  const { busy, run, pending } = useTask();
  useEffect(() => {
    api<Catalog>(url)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [url]);
  if (error) return <Empty text={error} />;
  if (!data) return <Loading />;
  const { commands, version } = data;
  function save(next: Command[]) {
    return run(async () => {
      const result = await api<Catalog & { synced: boolean }>(url, "PUT", {
        commands: next,
        version,
      });
      setData(result);
      setIndex(null);
      if (discord) toast.success(tr("已保存，请同步 Discord 命令"));
      else if (result.synced) toast.success(tr("已保存并同步 Telegram 菜单"));
      else toast.warning(tr("配置已保存，Telegram 菜单同步失败，请重试同步。"));
    });
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{tr("命令管理")}</h1>
        <div className="flex flex-wrap gap-2 max-sm:[&_button]:flex-1 max-sm:w-full">
          {discord && (
            <Confirm
              title={tr("同步 Discord 斜杠命令？")}
              description={tr(
                "将覆盖此应用在已配置服务器上的全部服务器级命令，包括其他同应用命令。全局命令不受影响。",
              )}
              action={tr("确认同步")}
              onConfirm={() =>
                run(async () => {
                  await api("discord/sync?bot=" + id, "POST");
                  toast.success(tr("已同步 Discord 命令"));
                })
              }
            >
              <Button variant="outline" disabled={busy}>
                <RefreshCw />
                {tr("同步 Discord")}
              </Button>
            </Confirm>
          )}
          {!discord && (
            <Button
              variant="outline"
              loading={pending === "sync"}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const { synced } = await api<{ synced: boolean }>("commands/sync?bot=" + id, "POST");
                  if (!synced) throw new Error(tr("未能同步菜单，请检查机器人配置"));
                  toast.success(tr("Telegram 菜单已同步"));
                }, "sync")
              }
            >
              <RefreshCw />
              {tr("同步菜单")}
            </Button>
          )}
          <Button disabled={busy || commands.length >= maxCommands} onClick={() => setIndex(-1)}>
            <Plus />
            {tr("新增命令")}
          </Button>
        </div>
      </div>
      <p className="lead">
        {tr("成员输入斜杠命令后，机器人请求指定的 Webhook 并回复结果。AI 无法调用这些命令。")}
      </p>
      <div className="flex items-center justify-between py-3">
        <h2>{tr("Webhook 命令")}</h2>
        <span className="text-xs text-muted-foreground">
          {tr("已启用")} {commands.filter((c) => c.enabled).length} / {commands.length}
        </span>
      </div>
      {!commands.length && <Empty text={tr("暂无命令，点击「新增命令」连接第一个 Webhook")} />}
      <div className="setting-group">
        {commands.map((c, i) => {
          const Icon = c.reply === "photo" ? Image : Text;
          return (
            <button
              key={c.command}
              onClick={() => setIndex(i)}
              disabled={busy}
              className="group flex w-full items-center gap-3 py-4 text-left hover:text-primary sm:gap-4"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Icon size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-base">/{c.command}</b>
                <span className="mt-1 block truncate text-sm text-muted-foreground">{c.description}</span>
              </span>
              <span className="hidden w-[35%] text-sm text-muted-foreground sm:block">
                <span className="block truncate">
                  <b className="mr-2 font-mono text-xs">{c.method}</b>
                  {new URL(c.url).hostname}
                </span>
                <span className="mt-1 block truncate text-xs">
                  {c.reply === "photo" ? tr("图片") : tr("文本")} · {c.path || tr("原文")}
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
                {c.enabled ? tr("已启用") : tr("已停用")}
              </span>
              <ChevronRight size={16} className="shrink-0 text-muted-foreground group-hover:text-primary" />
            </button>
          );
        })}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        {discord
          ? tr("保存后请手动同步 Discord 菜单。")
          : tr("系统保留 /start 和 /ping。保存后仅同步当前 Bot 的菜单。")}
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
