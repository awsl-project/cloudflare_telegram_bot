import { navigate } from "@/lib/navigation";
import { tr } from "@/lib/i18n";
import { useId, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Bell,
  GitBranch,
  Plus,
  Trash2,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import type { BotProfile, Group, Summary } from "../../../shared/admin";
import { efforts, protocols, supportsTemperature, type Protocol } from "../../../shared/ai";
import { groupFeatures } from "../../../shared/groups";
import { api } from "@/lib/api";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Confirm, useTask } from "@/components/common";

type Props = { summary: Summary; refresh: () => Promise<void> };

type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
} & (
  | Omit<React.ComponentProps<"input">, "children">
  | (React.ComponentProps<"select"> & { children: ReactNode })
);

function Field({ label, hint, error, ...props }: FieldProps) {
  const id = useId();
  const description = error || hint;
  const attrs = {
    id,
    "aria-describedby": description ? id + "-hint" : undefined,
    "aria-invalid": !!error,
  };
  return (
    <div className="field-row">
      <label htmlFor={id}>{label}</label>
      {"children" in props ? (
        <Select {...props} {...attrs} />
      ) : (
        <Input
          autoComplete={props.type === "password" ? "new-password" : "off"}
          spellCheck={false}
          {...props}
          {...attrs}
        />
      )}
      {description && (
        <p id={id + "-hint"} className={error ? "text-destructive" : "text-muted-foreground"}>
          {description}
        </p>
      )}
    </div>
  );
}

function Editor({
  summary,
  refresh,
  section,
  children,
  submit,
  save,
}: Props & {
  section: string;
  children: ReactNode;
  submit?: string;
  save?: (values: Record<string, string>) => Promise<string | void>;
}) {
  const { busy, run } = useTask();
  return (
    <form
      autoComplete="off"
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const values = Object.fromEntries(Array.from(new FormData(form), ([k, v]) => [k, String(v).trim()]));
        void run(async () => {
          let destination;
          if (save) destination = await save(values);
          else {
            const result = await api<{ state?: string }>("config/" + section, "PUT", {
              ...values,
              revision: summary.services.revision,
            });
            if (result.state === "failed") toast.warning(tr("已保存，请重新检查连接"));
          }
          await refresh();
          toast.success(tr("设置已保存"));
          if (!form.isConnected) return;
          if (destination) navigate("/" + destination);
        });
      }}
    >
      <fieldset disabled={busy} className="setting-group min-w-0 [&_.control:disabled]:opacity-90">
        {children}
      </fieldset>
      <div className="mt-4 flex justify-end">
        <Button loading={busy}>{busy ? tr("保存中…") : submit || tr("保存")}</Button>
      </div>
    </form>
  );
}

const services = () =>
  [
    ["ai", tr("AI 服务"), Cpu, "bg-indigo-500"],
    ["github", tr("GitHub 凭据"), GitBranch, "bg-zinc-600"],
    ["push", tr("推送服务"), Bell, "bg-red-500"],
    ["database", tr("数据库"), Database, "bg-teal-500"],
  ] as const;

export function ServiceLinks({ summary: s }: Pick<Props, "summary">) {
  const status = {
    ai: s.model,
    github: s.services.github ? tr("已配置") : tr("未配置"),
    push: s.pushKey ? tr("已开启") : tr("未开启"),
    database: tr("已初始化"),
  };
  return (
    <div className="setting-group">
      {services().map(([id, label, Icon, color]) => (
        <a className="bot-row" href={"/settings/" + id} key={id}>
          <span className={"app-icon size-[30px] rounded-lg " + color}>
            <Icon />
          </span>
          {label}
          <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground">
            {status[id]}
          </span>
          <ChevronRight />
        </a>
      ))}
    </div>
  );
}

function AIFields({ summary }: { summary: Summary }) {
  const { services: s } = summary;
  const [protocol, setProtocol] = useState<Protocol>(s.protocol ?? "chat");
  const [model, setModel] = useState(summary.model);
  const [effort, setEffort] = useState(s.effort ?? "");
  const id = model.trim();
  const levels = efforts(protocol, id);
  const fixed = levels.length === 1;
  const value = fixed ? levels[0] : levels.includes(effort) ? effort : "";
  const temperature = supportsTemperature(protocol, id, value);
  return (
    <>
      <Field
        name="protocol"
        label={tr("API 协议")}
        value={protocol}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
          setProtocol(e.target.value as Protocol);
          setEffort("");
        }}
      >
        {Object.entries(protocols).map(([key, item]) => (
          <option key={key} value={key}>
            {item.label}
          </option>
        ))}
      </Field>
      <Field
        name="url"
        type="url"
        label={tr("服务地址")}
        defaultValue={s.url}
        hint={tr("请求路径") + " · " + protocols[protocol].path}
        required
      />
      <Field
        name="model"
        label={tr("模型")}
        value={model}
        required
        maxLength={160}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setModel(e.target.value);
          setEffort("");
        }}
        error={
          protocol === "chat" && id === "gpt-6.1-terra"
            ? tr("GPT-6.1 Terra 的工具调用需要 Responses API")
            : undefined
        }
      />
      <Field
        name="classificationFormat"
        label={tr("分类输出格式")}
        defaultValue={s.classificationFormat ?? "json"}
      >
        <option value="json_schema">{tr("JSON Schema（严格）")}</option>
        <option value="json">{tr("JSON（兼容）")}</option>
      </Field>
      <Field
        name="effort"
        label={protocol === "messages" ? tr("输出强度") : tr("推理强度")}
        value={value}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEffort(e.target.value)}
        hint={!temperature && protocol !== "messages" ? tr("选择 none 后可设置采样温度。") : undefined}
      >
        {!fixed && <option value="">{tr("模型默认")}</option>}
        {levels.map((level) => (
          <option key={level} value={level}>
            {level}
          </option>
        ))}
      </Field>
      {temperature && (
        <Field
          key={protocol}
          name="temperature"
          type="number"
          label={tr("采样温度")}
          min={0}
          max={2}
          step="any"
          defaultValue={protocol === s.protocol ? s.temperature : undefined}
          placeholder={tr("模型默认")}
        />
      )}
      <Field
        name="key"
        type="password"
        label="API Key"
        placeholder={s.ai ? tr("留空保留现有密钥") : tr("输入密钥")}
        required={!s.ai}
      />
    </>
  );
}

function SettingsLink() {
  return (
    <a className="mb-3 inline-flex min-h-11 items-center text-primary" href="/settings">
      <ChevronLeft size={19} />
      {tr("系统设置")}
    </a>
  );
}

export function DatabaseSettings({
  summary,
  loading,
  setup,
}: {
  summary: Summary;
  loading: boolean;
  setup: () => Promise<void>;
}) {
  const migration = summary.database === "migration";
  return (
    <div className="wrap manage">
      {summary.ready && <SettingsLink />}
      <h1>{tr("数据库")}</h1>
      <div className="setting-group mt-6">
        <div className="setting-row">
          <div>
            <h3 className="flex items-center gap-2">
              <span className="app-icon bg-teal-500">
                <Database />
              </span>
              Cloudflare D1
            </h3>
            <p>
              {summary.ready
                ? tr("D1 数据表已就绪，无需迁移。")
                : migration
                  ? tr("检测到旧版数据库。迁移将补齐缺少的数据表和字段，保留已有记录。")
                  : tr("首次使用需要在 D1 创建数据表。完成后请到「我的 Bot」添加机器人。")}
            </p>
          </div>
          {summary.ready ? (
            <span className="flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400">
              <CheckCircle2 size={16} />
              {tr("已初始化")}
            </span>
          ) : (
            <Button loading={loading} onClick={setup}>
              {migration ? tr("迁移") : tr("初始化")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Service({ section, ...props }: Props & { section: string }) {
  const { services: s } = props.summary;
  const { busy, run } = useTask();
  const entry = services().find(([id]) => id === section);
  return (
    <div className="wrap manage">
      <SettingsLink />
      {entry && (
        <>
          <h1>{entry[1]}</h1>
          <p className="lead">
            {section === "ai"
              ? tr("审核和答疑共用此模型。服务地址不含 /v1，更换地址时请重新输入密钥。")
              : section === "github"
                ? tr("用于读取公开仓库。密钥保存后不可查看。")
                : tr("首次启用会生成推送密钥。清空联系方式可暂停推送，已有密钥会保留。")}
          </p>
          <Editor key={s.revision} section={section} {...props}>
            {section === "ai" ? (
              <AIFields summary={props.summary} />
            ) : section === "github" ? (
              <Field
                name="token"
                type="password"
                label="GitHub Token"
                placeholder={s.github ? tr("已配置，输入新密钥替换") : tr("输入密钥")}
                required
              />
            ) : (
              <Field
                name="subject"
                label={tr("联系方式")}
                defaultValue={s.subject}
                placeholder="mailto:admin@example.com"
              />
            )}
          </Editor>
          {section === "github" && s.github && (
            <Confirm
              danger
              title={tr("移除 GitHub 凭据？")}
              description={tr("将使用匿名访问，可能受到请求频率限制。")}
              action={tr("移除")}
              onConfirm={() =>
                run(async () => {
                  await api("config/github", "PUT", { revision: s.revision, clear: "yes" });
                  await props.refresh();
                })
              }
            >
              <Button className="text-destructive" variant="ghost" disabled={busy}>
                {tr("移除凭据")}
              </Button>
            </Confirm>
          )}
        </>
      )}
    </div>
  );
}

export function BotEditor({
  bot,
  app,
  discord = false,
  ...props
}: Props & { bot?: BotProfile; discord?: boolean; app?: Summary["services"]["discordBots"][number] }) {
  const { revision } = props.summary.services;
  const existing = discord ? app : bot;
  return (
    <>
      <h1>{existing ? tr("基本信息") : discord ? tr("添加 Discord Bot") : tr("添加 Telegram Bot")}</h1>
      <p className="lead">
        {existing
          ? tr("名称仅显示在控制台。留空 Token 会保留现有密钥。")
          : tr("验证 Token 后自动读取身份。名称可留空，稍后可在控制台修改。")}
      </p>
      <Editor
        {...props}
        section={discord ? "discord" : "telegram"}
        submit={existing ? tr("保存") : tr("验证并添加")}
        save={async (fields) => {
          if (bot && !fields.token) {
            await api("bots/" + bot.id, "PUT", { version: bot.version, name: fields.name });
            return "bots/" + bot.id;
          }
          const result = await api<{ id: string }>("config/" + (discord ? "discord" : "telegram"), "PUT", {
            ...fields,
            id: existing?.id,
            version: bot?.version,
            revision,
          });
          return "bots/" + result.id + (discord ? "" : "/status");
        }}
      >
        {existing && (
          <div className="field-row">
            Bot ID <p className="text-muted-foreground">{existing.id}</p>
          </div>
        )}
        <Field
          name="name"
          label={tr("显示名称")}
          defaultValue={existing?.name}
          maxLength={64}
          required={!!existing}
          placeholder={tr("使用平台名称")}
        />
        <Field
          name="token"
          label="Bot Token"
          type="password"
          placeholder={existing ? tr("已配置，输入新密钥替换") : tr("输入 Token")}
          required={!existing}
        />
      </Editor>
      <p className="footnote">
        {discord
          ? tr("保存后，将以下地址填入 Discord 开发者后台的 Interactions Endpoint URL。")
          : tr("添加或更换 Token 后可在连接状态中初始化 Webhook。")}
        {discord && (
          <code className="mt-2 block select-all break-all">{location.origin}/webhook/discord</code>
        )}
      </p>
    </>
  );
}

export function GroupEditor({
  bot,
  group,
  discordBot,
  ...props
}: Props & { bot?: BotProfile; group?: Group; discordBot?: string }) {
  const [open, setOpen] = useState(false);
  const { busy, run, pending } = useTask();
  const label = group ? tr("编辑频道") : bot ? tr("添加群聊") : tr("添加频道");
  const owner = bot?.id || discordBot;
  const revision = props.summary.services.revision;
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!busy) setOpen(value);
      }}
    >
      <SheetTrigger asChild>
        <Button variant="ghost" className="text-primary">
          {!group && <Plus />}
          {label}
        </Button>
      </SheetTrigger>
      <SheetContent side="editor" showCloseButton={false} aria-describedby={undefined}>
        <SheetTitle className="sheet-title">
          <span className="truncate">
            {group ? label + " · " + (group.nickname || group.title || group.id) : label}
          </span>
        </SheetTitle>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const field = (key: string) => String(values.get(key) ?? "").trim();
            const id = bot ? field("id") : group?.id || field("server") + ":" + field("channel");
            const flags = Object.keys(groupFeatures.discord)
              .map((_, i) => (values.has("f" + i) ? "1" : "0"))
              .join("");
            void run(async () => {
              await api("config/group", "PUT", { bot: owner, id, revision, flags });
              await props.refresh();
              setOpen(false);
              toast.success(tr("设置已保存"));
            }, "save");
          }}
        >
          <div className="sheet-body pt-0">
            <fieldset className="setting-group min-w-0" disabled={busy}>
              {bot ? (
                <Field
                  name="id"
                  label={tr("Telegram 群 ID")}
                  required
                  placeholder="-100…"
                  pattern="-[0-9]+"
                />
              ) : (
                <>
                  {!group && (
                    <>
                      <Field name="server" label={tr("服务器 ID")} inputMode="numeric" required />
                      <Field name="channel" label={tr("频道 ID")} inputMode="numeric" required />
                    </>
                  )}
                  {Object.values(groupFeatures.discord).map((label, i) => (
                    <label className="setting-row" key={i}>
                      <span className="min-w-0 flex-1">
                        {tr(label)}
                        {i === 1 && (
                          <span className="hint">{tr("每 15 分钟同步，首次读取最近 100 条消息。")}</span>
                        )}
                        {i === 2 && (
                          <span className="hint">
                            {tr("上下文仅在本频道共享。开启聊天记录后，回答会参考同步的消息。")}
                          </span>
                        )}
                        {i === 3 && (
                          <span className="hint">
                            {tr("允许删除本频道消息，或从整个服务器移出、封禁成员。")}
                          </span>
                        )}
                      </span>
                      <input
                        aria-label={tr(label)}
                        type="checkbox"
                        name={"f" + i}
                        role="switch"
                        className="switch"
                        defaultChecked={group?.flags[i] ?? i === 0}
                      />
                    </label>
                  ))}
                </>
              )}
            </fieldset>
          </div>
          <div className="sheet-actions">
            {group && (
              <Confirm
                danger
                title={tr("移除此频道？")}
                description={tr("保留历史记录，停止处理后续消息和命令。")}
                action={tr("移除")}
                onConfirm={() =>
                  run(async () => {
                    await api("config/group", "PUT", { bot: owner, id: group.id, revision, remove: "yes" });
                    await props.refresh();
                  })
                }
              >
                <Button
                  type="button"
                  disabled={busy}
                  size="icon"
                  variant="ghost"
                  aria-label={tr("移除频道")}
                  className="mr-auto text-destructive"
                >
                  <Trash2 />
                </Button>
              </Confirm>
            )}

            <Button type="button" disabled={busy} variant="secondary" onClick={() => setOpen(false)}>
              {tr("取消")}
            </Button>
            <Button type="submit" disabled={busy} loading={pending === "save"}>
              {tr("保存")}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

export function RemoveGroup({ bot, group, ...props }: Props & { bot: BotProfile; group: Group }) {
  const { busy, run } = useTask();
  return (
    <Confirm
      danger
      title={tr("从当前 Bot 移除群聊？")}
      description={tr("历史记录和单独设置会保留，不影响其他 Bot。")}
      action={tr("移除")}
      onConfirm={() =>
        run(async () => {
          await api("config/group", "PUT", {
            bot: bot.id,
            id: group.id,
            revision: props.summary.services.revision,
            remove: "yes",
          });
          await props.refresh();
          navigate("/bots/" + bot.id + "/groups");
        })
      }
    >
      <Button disabled={busy} variant="ghost" className="mt-6 text-destructive">
        {tr("移除群聊")}
      </Button>
    </Confirm>
  );
}
