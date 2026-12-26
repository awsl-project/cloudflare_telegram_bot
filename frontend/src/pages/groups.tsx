import { useState } from "react";
import { refreshDays } from "../../../shared/admin";
import { Check, CircleMinus, Pencil, Radio, RefreshCw, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { groupFeatures, groupName, type Group } from "../../../shared/groups";
import { GroupAvatar } from "@/components/group-avatar";
import { Empty, useTask } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Summary } from "@/lib/api";

function GroupRow({ group, refresh }: { group: Group; refresh: () => Promise<void> }) {
  const { id, platform, nickname, flags } = group;
  const [editing, setEditing] = useState(false);
  const { busy, run } = useTask();
  const discord = platform === "discord";
  const features = Object.values(groupFeatures[platform]);
  const name = groupName(group);
  return (
    <div className="grid items-center gap-4 py-5 lg:grid-cols-[minmax(230px,1.15fr)_2fr]">
      <div className="flex min-w-0 items-center gap-3">
        <GroupAvatar group={id} size={36} />
        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              className="flex flex-wrap gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const next = String(new FormData(e.currentTarget).get("nickname") || "").trim();
                void run(async () => {
                  await api("groups/nickname", "PUT", { id, platform, nickname: next });
                  await refresh();
                  setEditing(false);
                  toast.success(next ? "已保存群昵称" : "已恢复默认名称");
                });
              }}
            >
              <Input
                autoFocus
                name="nickname"
                aria-label="群昵称"
                maxLength={48}
                defaultValue={nickname}
                placeholder={group.title || "留空恢复默认名称"}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !busy) setEditing(false);
                }}
              />
              <Button size="sm" disabled={busy}>
                保存
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                取消
              </Button>
            </form>
          ) : (
            <button
              className="flex max-w-full items-center gap-2 text-left font-semibold hover:text-primary"
              aria-label={"编辑昵称 " + name}
              onClick={() => setEditing(true)}
            >
              <span className="truncate" title={name}>
                {name}
              </span>
              <Pencil className="size-3.5 shrink-0 text-primary" />
            </button>
          )}
          <p className="mt-1 text-xs break-all text-muted-foreground">
            {discord ? (
              <>
                服务器 {id.split(":")[0]}
                <br />
                频道 {id.split(":")[1]}
              </>
            ) : (
              id
            )}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {features.map((f, i) => (
          <span className="flex items-center gap-2" key={f}>
            {flags[i] ? (
              <Check className="size-4 text-emerald-600" aria-label="已开启" />
            ) : (
              <CircleMinus className="size-4 text-muted-foreground" aria-label="未开启" />
            )}
            {f}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Groups({ summary: s, refresh }: { summary: Summary; refresh: () => Promise<void> }) {
  const { busy, run } = useTask();
  return (
    <div className="wrap">
      <h1 className="flex justify-between">
        群组管理 <span className="font-semibold">{s.groups.length}</span>
      </h1>
      <p className="lead">
        每 {refreshDays} 天更新一次 Telegram 群名。自定义昵称只在后台显示，更新群名时会保留。
      </p>
      {!s.groups.length && <Empty icon={UsersRound} text="还没有配置群组" />}
      {(["telegram", "discord"] as const).map((platform) => {
        const groups = s.groups.filter((g) => g.platform === platform);
        if (!groups.length) return null;
        return (
          <section key={platform} className="mb-6">
            <div className="mb-2 flex items-center justify-between">
              <h2>{platform === "discord" ? "Discord" : "Telegram"}</h2>
              {platform === "telegram" && (
                <Button
                  variant="ghost"
                  className="text-primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { updated, failed } = await api<{ updated: number; failed: number }>(
                        "groups/sync",
                        "POST",
                      );
                      await refresh();
                      if (failed) toast.warning(`已更新 ${updated} 个群名，${failed} 个未能获取`);
                      else toast.success(`已更新 ${updated} 个群名`);
                    })
                  }
                >
                  <RefreshCw className={busy ? "animate-spin" : ""} />
                  更新群名
                </Button>
              )}
              {platform === "discord" && (
                <Button
                  variant="ghost"
                  className="text-primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const { state } = await api<{ state: string }>("discord/connect", "POST");
                      toast(
                        (
                          {
                            connected: "已连接 Discord",
                            connecting: "正在连接，请稍后再查",
                            disabled: "请检查 Discord 配置",
                            webhook: "已配置 HTTP 交互模式",
                          } as Record<string, string>
                        )[state],
                      );
                    })
                  }
                >
                  <Radio />
                  检查连接
                </Button>
              )}
            </div>
            <div className="setting-group">
              {groups.map((g) => (
                <GroupRow key={g.id} group={g} refresh={refresh} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
