import { tr } from "@/lib/i18n";
import { useState } from "react";
import { DropdownMenu as Menu } from "radix-ui";
import { Check, ChevronsUpDown, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { validateRequest, commandName, reserved, type Command } from "../../../shared/commands";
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
  discord: boolean;
  commands: Command[];
  index: number;
  busy: boolean;
  save: (commands: Command[]) => void;
  close: () => void;
};

function Picker<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger className="flex min-h-12 w-full items-center justify-between gap-2">
        {label}
        <span className="flex items-center gap-1.5 text-primary">
          {options[value]}
          <ChevronsUpDown size={16} />
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={4} collisionPadding={12} className="action-menu">
          <Menu.RadioGroup value={value} onValueChange={(key) => onChange(key as T)}>
            {Object.keys(options).map((key) => (
              <Menu.RadioItem value={key} key={key}>
                {options[key as T]}
                <Menu.ItemIndicator className="ml-auto text-primary">
                  <Check />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function CommandEditor({ discord, commands, index, busy, save, close }: Props) {
  const [draft, setDraft] = useState(commands[index] ?? blank);
  const [headers, setHeaders] = useState(JSON.stringify(draft.headers, null, 2) ?? "");
  const [body, setBody] = useState(JSON.stringify(draft.body, null, 2) ?? "");
  function submit() {
    if (busy) return;
    if (
      reserved.includes(draft.command) ||
      commands.some((c, i) => i !== index && c.command === draft.command)
    ) {
      toast.error(tr("命令名重复或已被系统保留"));
      return;
    }
    const next = [...commands];
    try {
      const entry = {
        ...draft,
        headers: headers.trim() ? JSON.parse(headers) : undefined,
        body: draft.method === "POST" && body.trim() ? JSON.parse(body) : undefined,
      };
      validateRequest(entry);
      next[index < 0 ? commands.length : index] = entry;
    } catch (e) {
      toast.error(
        e instanceof SyntaxError ? tr("请检查请求头和请求体的 JSON 格式") : tr((e as Error).message),
      );
      return;
    }
    save(next);
  }
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <SheetContent side="editor" showCloseButton={false}>
        <SheetHeader className="items-center px-6 pt-5 pb-0 text-center">
          <SheetTitle className="text-[17px]">{index < 0 ? tr("新增命令") : tr("编辑命令")}</SheetTitle>
          <SheetDescription>{tr("只填写可信的公开 HTTPS 地址，请勿在地址中放入密钥。")}</SheetDescription>
        </SheetHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="sheet-body space-y-4 text-[15px]" inert={busy}>
            <div className="setting-group">
              <label className="sheet-field">
                {tr("命令名称")}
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
              <label className="sheet-field">
                {tr("菜单描述")}
                <Input
                  required
                  maxLength={256}
                  placeholder={tr("查询天气")}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </label>
              <label className="sheet-field">
                {tr("Webhook 地址")}
                <Input
                  type="url"
                  required
                  maxLength={2048}
                  placeholder="https://example.com/api"
                  value={draft.url}
                  onChange={(e) => setDraft({ ...draft, url: e.target.value })}
                />
              </label>
            </div>
            <div className="setting-group">
              <Picker
                label={tr("请求方法")}
                value={draft.method}
                options={{ GET: "GET", POST: "POST" }}
                onChange={(method) => setDraft({ ...draft, method })}
              />
              <Picker
                label={tr("回复方式")}
                value={draft.reply}
                options={{ text: tr("文本"), photo: tr("图片链接转图片") }}
                onChange={(reply) => setDraft({ ...draft, reply })}
              />
            </div>
            <label className="panel block py-4">
              JSONPath <span className="text-muted-foreground">{tr("（可选）")}</span>
              <Input
                maxLength={256}
                className="mt-2 font-mono"
                placeholder="$.data[0].url"
                value={draft.path}
                onChange={(e) => setDraft({ ...draft, path: e.target.value.trim() })}
              />
              <span className="mt-2 block text-xs leading-5 text-muted-foreground">
                {tr("留空使用原文，$ 读取 JSON 根值。图片需返回 HTTPS 链接。")}
              </span>
            </label>
            <details open={!!draft.headers || !!draft.body} className="panel py-2">
              <summary className="cursor-pointer font-medium">{tr("自定义请求")}</summary>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                {tr("内容对管理员可见。请勿填写密钥、Cookie 或其他凭据。")}
              </p>
              <label className="mt-3 block">
                {tr("请求头（JSON）")}
                <textarea
                  className="editor font-mono"
                  rows={3}
                  maxLength={4096}
                  spellCheck={false}
                  placeholder={'{"Accept": "application/json"}'}
                  value={headers}
                  onChange={(e) => setHeaders(e.target.value)}
                />
              </label>
              {draft.method === "POST" && (
                <label className="mt-3 block">
                  {tr("请求体模板（JSON）")}
                  <textarea
                    className="editor font-mono"
                    rows={4}
                    maxLength={8192}
                    spellCheck={false}
                    placeholder={'{"command":"{{command}}","args":"{{args}}"}'}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                  <span className="block text-xs leading-5 text-muted-foreground">
                    {tr("留空使用默认格式。字符串中可插入")} {"{{command}}"} {tr("和")} {"{{args}}"}。
                  </span>
                </label>
              )}
            </details>
            <label className="panel flex min-h-14 cursor-pointer items-center justify-between gap-4">
              <input
                type="checkbox"
                className="switch order-last"
                role="switch"
                checked={draft.passArgs}
                onChange={(e) => setDraft({ ...draft, passArgs: e.target.checked })}
              />
              {tr("向 Webhook 传递命令参数（args）")}
            </label>
            <label className="panel flex min-h-14 cursor-pointer items-center justify-between gap-4">
              <input
                type="checkbox"
                className="switch order-last"
                role="switch"
                checked={draft.enabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              />
              {tr("启用命令")}
            </label>
          </div>
          <div className="sheet-actions max-sm:[&_button]:px-3">
            {index >= 0 && (
              <Confirm
                title={tr("删除 /{0}？", commands[index].command)}
                description={tr("此命令将从所有机器人菜单中移除。")}
                danger
                action={tr("删除")}
                onConfirm={() => save(commands.filter((_, i) => i !== index))}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mr-auto text-destructive"
                  aria-label={tr("删除")}
                  disabled={busy}
                >
                  <Trash2 />
                </Button>
              </Confirm>
            )}
            <Button type="button" disabled={busy} variant="secondary" onClick={() => close()}>
              {tr("取消")}
            </Button>
            <Button loading={busy} type="submit">
              {busy ? tr("保存中…") : discord ? tr("保存") : tr("保存并同步")}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
