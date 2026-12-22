import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { commandName, reserved, type Command } from "../../../shared/commands";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Confirm } from "@/components/common";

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

type Props = {
  commands: Command[];
  index: number;
  busy: boolean;
  save: (commands: Command[]) => void;
  close: () => void;
};

export function CommandEditor({ commands, index, busy, save, close }: Props) {
  const [draft, setDraft] = useState(commands[index] ?? blank);
  function submit() {
    if (busy) return;
    if (
      reserved.includes(draft.command) ||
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
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <SheetContent className="w-full gap-0 sm:max-w-[470px]">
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
                pattern={commandName.source}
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
                  onChange={(e) => setDraft({ ...draft, method: e.target.value as Command["method"] })}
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
                <Button type="button" variant="ghost" className="mr-auto text-destructive" disabled={busy}>
                  <Trash2 />
                  删除
                </Button>
              </Confirm>
            )}
            <Button type="button" disabled={busy} variant="outline" onClick={() => close()}>
              取消
            </Button>
            <Button disabled={busy} type="submit">
              {busy ? "保存中…" : "保存并同步"}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
