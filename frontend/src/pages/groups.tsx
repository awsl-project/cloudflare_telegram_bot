import { Check, CircleMinus, UsersRound } from "lucide-react";
import { groupFeatures, type Summary } from "../../../shared/admin";
import { Empty } from "@/components/common";

export function Groups({ summary: s }: { summary: Summary }) {
  const features = Object.values(groupFeatures);
  return (
    <div className="wrap">
      <h1>群组管理</h1>
      <p className="lead">共 {s.groups.length} 个群组。各项功能通过独立的群组白名单启用。</p>
      {!s.groups.length ? (
        <Empty icon={UsersRound} text="还没有配置群组" />
      ) : (
        <div className="divide-y border-y">
          {s.groups.map((g) => (
            <div className="grid items-center gap-5 py-6 xl:grid-cols-[minmax(200px,1fr)_2fr]" key={g.id}>
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-muted">
                  <UsersRound size={18} />
                </span>
                <b>{g.id}</b>
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
                {features.map((f, i) => (
                  <span className="flex items-center gap-2" key={f}>
                    {g.flags[i] ? (
                      <Check className="size-4 text-emerald-600" aria-label="已开启" />
                    ) : (
                      <CircleMinus className="size-4 text-muted-foreground" aria-label="未开启" />
                    )}
                    {f}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="lead">
        如需调整，请更新对应的 GitHub Actions 或 Worker
        Secret。启用入群验证的群组会合并发送欢迎消息和验证按钮。
      </p>
    </div>
  );
}
