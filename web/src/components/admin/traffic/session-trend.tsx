import { AdminTable } from "@/components/admin/table";
import type { TrendPoint } from "@/modules/traffic-reports/client";
import { formatCount, formatMonthDay } from "./traffic-format";

const TICK_STEPS = [1, 2, 5];
const TICK_COUNT = 4;
const MAX_DATE_LABELS = 7;

/** 取整的刻度，最高刻度不低於最大值。 */
export function axisTicks(max: number): number[] {
  let step = 1;
  for (let scale = 1; step * TICK_COUNT < max; scale *= 10) {
    step = TICK_STEPS.map((value) => value * scale).find((value) => value * TICK_COUNT >= max) ?? 10 * scale;
  }
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, index) => index * step);
}

type SessionTrendProps = { trend: TrendPoint[]; total: number; previousTotal: number; scope: string; weekly: boolean };

/** 進站次數長條圖；每段數字另以表格提供。 */
export function SessionTrend({ trend, total, previousTotal, scope, weekly }: SessionTrendProps) {
  const ticks = axisTicks(Math.max(...trend.map((point) => point.sessions), 0));
  const top = ticks[ticks.length - 1];
  const labelEvery = Math.ceil(trend.length / MAX_DATE_LABELS);

  return (
    <section aria-labelledby="traffic-trend" className="admin-card p-5">
      <h2 id="traffic-trend" className="text-lg font-semibold text-primary">進站趨勢</h2>
      <p className="text-sm text-base-300">
        {scope}，{weekly ? "每週（標示起始日，最後一段不足七天）" : "每日"}進站次數，共 {formatCount(total)} 次（前期 {formatCount(previousTotal)} 次）
      </p>
      <div aria-hidden="true" className="mt-5 flex gap-2">
        <div className="relative h-48 w-9 shrink-0 text-xs tabular-nums text-base-300">
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(tick / top) * 100}%` }}>{formatCount(tick)}</span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-48">
            {ticks.map((tick) => <span key={tick} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(tick / top) * 100}%` }} />)}
            <div className="absolute inset-0 flex">
              {trend.map((point) => (
                <div key={point.startDate} className="group relative flex min-w-0 flex-1 items-end justify-center px-px hover:bg-base-100/70">
                  <span className="w-full max-w-6 rounded-t bg-brand group-hover:bg-brand-hover" style={{ height: `${(point.sessions / top) * 100}%` }} />
                  <span className="pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded bg-primary px-2 py-1 text-xs text-white group-hover:block group-first:left-0 group-last:right-0">
                    {formatMonthDay(point.startDate)}　{formatCount(point.sessions)} 次
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-1 flex h-5 text-xs text-base-300">
            {trend.map((point, index) => (
              <span key={point.startDate} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
                {index % labelEvery === 0 ? formatMonthDay(point.startDate) : null}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer py-2 text-base-300">用表格看每段數字</summary>
        <AdminTable ariaLabel="進站趨勢資料表" className="max-h-80 overflow-y-auto">
          <thead className="bg-base-100 text-left text-base-300">
            <tr><th className="px-3 py-2">{weekly ? "起始日期" : "日期"}</th><th className="px-3 py-2 text-right">進站次數</th></tr>
          </thead>
          <tbody className="tabular-nums">
            {trend.map((point) => (
              <tr key={point.startDate} className="border-t border-line">
                <td className="px-3 py-2">{point.startDate}</td>
                <td className="px-3 py-2 text-right">{formatCount(point.sessions)}</td>
              </tr>
            ))}
          </tbody>
        </AdminTable>
      </details>
    </section>
  );
}
