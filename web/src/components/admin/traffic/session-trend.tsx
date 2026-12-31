import type { TrendPoint } from "@/modules/traffic-reports/client";
import { formatCount } from "./traffic-format";
import { TrendChart } from "./trend-chart";

type SessionTrendProps = { trend: TrendPoint[]; total: number; previousTotal: number; scope: string; weekly: boolean };

/** 進站次數長條圖。 */
export function SessionTrend({ trend, total, previousTotal, scope, weekly }: SessionTrendProps) {
  return (
    <section aria-labelledby="traffic-trend" className="admin-card p-5">
      <h2 id="traffic-trend" className="text-lg font-semibold text-primary">進站趨勢</h2>
      <p className="text-sm text-base-300">
        {scope}，{weekly ? "每週（標示起始日，最後一段不足七天）" : "每日"}進站次數，共 {formatCount(total)} 次（前期 {formatCount(previousTotal)} 次）
      </p>
      <TrendChart
        points={trend.map(({ startDate, sessions }) => ({ date: startDate, value: sessions }))}
        name="進站趨勢"
        dateLabel={weekly ? "起始日期" : "日期"}
        valueLabel="進站次數"
      />
    </section>
  );
}
