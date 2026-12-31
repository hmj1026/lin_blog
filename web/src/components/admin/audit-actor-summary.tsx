import Link from "next/link";
import { formatTaipeiDateTime } from "@/lib/format";
import type { AuditActorSummary } from "@/modules/audit";

type Props = { actors: AuditActorSummary[]; current?: string; hrefOf: (actorId: string) => string };

/** 期間內每位操作者的次數；點選後套用該操作者。 */
export function AuditActorSummaryList({ actors, current, hrefOf }: Props) {
  if (actors.length === 0) return null;
  return (
    <section aria-labelledby="audit-actors" className="space-y-3 admin-card p-4">
      <h2 id="audit-actors" className="text-lg font-semibold text-primary">操作者摘要</h2>
      <p className="text-sm text-base-300">只依日期統計，不受其他篩選影響。</p>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {actors.map(({ actorId, actorName, total, high, lastAt }) => (
          <li key={actorId}>
            <Link href={hrefOf(actorId) as never} aria-current={actorId === current ? "true" : undefined}
              className="block rounded-lg border border-line p-3 text-sm text-primary hover:bg-base-100 aria-[current]:border-primary">
              <span className="block break-all font-semibold">{actorName}</span>
              <span className="block">{total} 次操作，高風險 {high} 次</span>
              <span className="block text-base-300">最近：{formatTaipeiDateTime(lastAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
