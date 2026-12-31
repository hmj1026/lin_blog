import Link from "next/link";
import { AdminTable } from "@/components/admin/table";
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

type TrendChartProps = {
  /** date 為 YYYY-MM-DD。 */
  points: Array<{ date: string; value: number }>;
  name: string;
  dateLabel: string;
  valueLabel: string;
  /** 提供時可點選日期。 */
  hrefOf?: (date: string) => string;
};

/** 直條趨勢圖；每段數字另以表格提供。 */
export function TrendChart({ points, name, dateLabel, valueLabel, hrefOf }: TrendChartProps) {
  const ticks = axisTicks(Math.max(...points.map((point) => point.value), 0));
  const top = ticks[ticks.length - 1];
  const labelEvery = Math.ceil(points.length / MAX_DATE_LABELS);

  return (
    <>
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
              {points.map((point) => (
                <div key={point.date} className="group relative flex min-w-0 flex-1 items-end justify-center px-px hover:bg-base-100/70">
                  <span className="w-full max-w-6 rounded-t bg-brand group-hover:bg-brand-hover" style={{ height: `${(point.value / top) * 100}%` }} />
                  {/* 滑鼠的捷徑；鍵盤、觸控與螢幕報讀使用下方表格的連結 */}
                  {hrefOf ? <Link href={hrefOf(point.date) as never} scroll={false} tabIndex={-1} className="absolute inset-0" /> : null}
                  <span className="pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded bg-primary px-2 py-1 text-xs text-white group-hover:block group-first:left-0 group-last:right-0">
                    {formatMonthDay(point.date)}　{formatCount(point.value)} 次
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-1 flex h-5 text-xs text-base-300">
            {points.map((point, index) => (
              <span key={point.date} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
                {index % labelEvery === 0 ? formatMonthDay(point.date) : null}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer py-2 text-base-300">用表格看每段數字</summary>
        <AdminTable ariaLabel={`${name}資料表`} className="max-h-80 overflow-y-auto">
          <thead className="bg-base-100 text-left text-base-300">
            <tr><th className="px-3 py-2">{dateLabel}</th><th className="px-3 py-2 text-right">{valueLabel}</th></tr>
          </thead>
          <tbody className="tabular-nums">
            {points.map((point) => (
              <tr key={point.date} className="border-t border-line">
                <td className="px-3 py-2">
                  {hrefOf ? (
                    <Link href={hrefOf(point.date) as never} scroll={false} className="inline-flex min-h-11 items-center text-primary underline decoration-line underline-offset-4 hover:decoration-current md:min-h-0">{point.date}</Link>
                  ) : point.date}
                </td>
                <td className="px-3 py-2 text-right">{formatCount(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </AdminTable>
      </details>
    </>
  );
}
