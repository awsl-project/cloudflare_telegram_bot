import { tr } from "@/lib/i18n";
import { messageSource } from "../../../shared/groups";
import type { Item } from "@/lib/api";

export function ReviewIdentity({ item }: { item: Item }) {
  if (!item.id || item.state !== "pending") return null;
  const { discord, group } = messageSource(item);
  const { actor } = item;
  return (
    <span className="my-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[13px] text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
      <span>
        {discord ? tr("频道") : tr("群")} ID <bdi>{group}</bdi>
      </span>
      <span>
        {item.sender.startsWith("Chat-") ? tr("发言身份") : tr("发送者")}{" "}
        <bdi className="font-medium text-foreground">{actor?.name || tr("名称未知")}</bdi>{" "}
        {actor ? (
          <bdi>ID {actor.id}</bdi>
        ) : (
          <bdi>
            {tr("（ID 未知 ·")} {item.sender}）
          </bdi>
        )}
      </span>
    </span>
  );
}
