import { tr } from "@/lib/i18n";
import { messageSource } from "../../../shared/groups";
import { memberLabel, type Item } from "@/lib/api";

export function ReviewIdentity({ item }: { item: Item }) {
  if (!item.id) return null;
  const { discord, group } = messageSource(item);
  const { actor } = item;
  return (
    <span className="my-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[13px] text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
      <span>
        {discord ? tr("频道") : tr("群")} ID <bdi>{group}</bdi>
      </span>
      <span>
        {Number(actor?.id || item.sender) < 0 ? tr("发言身份") : tr("发送者")}{" "}
        <bdi className="font-medium text-foreground">{memberLabel(actor, item.sender)}</bdi>
      </span>
    </span>
  );
}
