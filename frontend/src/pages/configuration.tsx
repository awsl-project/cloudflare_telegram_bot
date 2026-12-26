import { navigate } from "@/lib/navigation";
import { tr } from "@/lib/i18n";
import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Cpu, Bell, GitBranch, Plus } from "lucide-react";
import { toast } from "sonner";
import type { BotProfile, Group, Summary } from "../../../shared/admin";
import { efforts, protocols, supportsTemperature, type Protocol } from "../../../shared/ai";
import { groupFeatures } from "../../../shared/groups";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Confirm, useTask } from "@/components/common";

type Props = { summary: Summary; refresh: () => Promise<void> };
function Field({ label, ...props }: React.ComponentProps<"input"> & { label: string }) {
  return (
    <label className="grid items-center gap-2 py-3 text-sm font-medium sm:grid-cols-[10rem_1fr]">
      {label}
      <Input
        autoComplete={props.type === "password" ? "new-password" : "off"}
        spellCheck={false}
        {...props}
      />
    </label>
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
          form.reset();
          await refresh();
          toast.success(tr("设置已保存"));
          if (destination) navigate("/" + destination);
        });
      }}
    >
      <div className="setting-group">{children}</div>
      <div className="mt-4 flex justify-end">
        <Button disabled={busy}>{submit || tr("保存")}</Button>
      </div>
    </form>
  );
}

const services = () =>
  [
    ["ai", tr("AI 服务"), Cpu, "bg-indigo-500"],
    ["github", tr("GitHub 凭据"), GitBranch, "bg-zinc-600"],
    ["push", tr("推送服务"), Bell, "bg-red-500"],
  ] as const;

export function ServiceLinks({ summary: s }: Pick<Props, "summary">) {
  const status = {
    ai: s.model,
    github: s.services.github ? tr("已配置") : tr("未配置"),
    push: s.pushKey ? tr("已开启") : tr("未开启"),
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
  const label = "grid items-center gap-2 py-3 text-sm font-medium sm:grid-cols-[10rem_1fr]";
  return (
    <>
      <label className={label}>
        {tr("API 协议")}
        <select name="protocol" className="control" value={protocol} onChange={(e) => {
          setProtocol(e.target.value as Protocol);
          setEffort("");
        }}>
          {Object.entries(protocols).map(([key, item]) => (
            <option key={key} value={key}>{item.label}</option>
          ))}
        </select>
      </label>
      <Field name="url" type="url" label={tr("服务地址")} defaultValue={s.url} required />
      <p className="break-all pb-2 text-sm text-muted-foreground sm:ml-[10.5rem]">
        {tr("请求路径")} · {protocols[protocol].path}
      </p>
      <Field name="model" label={tr("模型")} value={model} required maxLength={160}
        onChange={(e) => { setModel(e.target.value); setEffort(""); }} />
      {protocol === "chat" && id === "gpt-6.1-terra" && (
        <p className="text-sm text-destructive">{tr("GPT-6.1 Terra 的工具调用需要 Responses API")}</p>
      )}
      <label className={label}>
        {tr("分类输出格式")}
        <select name="classificationFormat" className="control" defaultValue={s.classificationFormat ?? "json"}>
          <option value="json_schema">{tr("JSON Schema（严格）")}</option>
          <option value="json">{tr("JSON（兼容）")}</option>
        </select>
      </label>
      <label className={label}>
        {protocol === "messages" ? tr("输出强度") : tr("推理强度")}
        <select name="effort" className="control" value={value} onChange={(e) => setEffort(e.target.value)}>
          {!fixed && <option value="">{tr("模型默认")}</option>}
          {levels.map(level => <option key={level} value={level}>{level}</option>)}
        </select>
      </label>
      {supportsTemperature(protocol, id, value) ? (
        <Field key={protocol} name="temperature" type="number" label={tr("采样温度")} min={0} max={2}
          step="any" defaultValue={protocol === s.protocol ? s.temperature : undefined} placeholder={tr("模型默认")} />
      ) : protocol !== "messages" && (
        <p className="pb-2 text-sm text-muted-foreground sm:ml-[10.5rem]">
          {tr("推理强度选 none 后可设置采样温度。")}
        </p>
      )}
      <Field name="key" type="password" label="API Key"
        placeholder={s.ai ? tr("留空保留现有密钥") : tr("输入密钥")} required={!s.ai} />
    </>
  );
}

export function Service({ section, ...props }: Props & { section: string }) {
  const { services: s } = props.summary;
  const { busy, run } = useTask();
  const entry = services().find(([id]) => id === section);
  return (
    <div className="wrap manage">
      <a className="mb-3 inline-flex min-h-11 items-center text-primary" href="/settings">
        <ChevronLeft size={19} />
        {tr("系统设置")}
      </a>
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
  discord = false,
  ...props
}: Props & { bot?: BotProfile; discord?: boolean }) {
  const { revision, discord: app } = props.summary.services;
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
          const result = await api<{ id?: string; state?: string }>(
            "config/" + (discord ? "discord" : "telegram"),
            "PUT",
            { ...fields, id: existing?.id, version: bot?.version, revision },
          );
          if (result.state === "failed") toast.warning(tr("已保存，请重新检查连接"));
          return discord ? "bots/discord" : "bots/" + result.id + "/status";
        }}
      >
        {existing && (
          <div className="setting-row text-sm">
            Bot ID <span className="text-muted-foreground">{existing.id}</span>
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
        {discord && (
          <Field
            name="publicKey"
            label={tr("Interactions 公钥")}
            defaultValue={app?.publicKey}
            placeholder={tr("使用 Gateway 时留空")}
          />
        )}
      </Editor>
      <p className="mt-4 text-sm text-muted-foreground">
        {discord
          ? tr("仅 HTTP 命令需要公钥。消息审核通过 Gateway 接收。")
          : tr("添加或更换 Token 后可在连接状态中初始化 Webhook。")}
      </p>
    </>
  );
}

export function GroupEditor({ bot, group, ...props }: Props & { bot?: BotProfile; group?: Group }) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useTask();
  const label = group ? tr("编辑频道") : bot ? tr("添加群聊") : tr("添加频道");
  const owner = bot?.id || "discord";
  const revision = props.summary.services.revision;
  if (!open)
    return (
      <Button variant="ghost" className="text-primary" onClick={() => setOpen(true)}>
        {!group && <Plus />}
        {label}
      </Button>
    );
  return (
    <div className="mb-5">
      <div className="flex items-center justify-between">
        <h2>{label}</h2>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          {tr("取消")}
        </Button>
      </div>
      <Editor
        {...props}
        section="group"
        save={async (values) => {
          const id = bot ? values.id : group?.id || values.server + ":" + values.channel;
          const flags = [0, 1, 2].map((i) => (values["f" + i] ? "1" : "0")).join("");
          const result = await api<{ state?: string }>("config/group", "PUT", {
            bot: owner,
            id,
            revision,
            flags,
          });
          if (result.state === "failed") toast.warning(tr("已保存，请重新检查连接"));
          setOpen(false);
        }}
      >
        {bot ? (
          <Field name="id" label={tr("Telegram 群 ID")} required placeholder="-100…" pattern="-[0-9]+" />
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
                {tr(label)}
                <input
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
      </Editor>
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
          <Button disabled={busy} variant="ghost" className="text-destructive">
            {tr("移除频道")}
          </Button>
        </Confirm>
      )}
    </div>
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
