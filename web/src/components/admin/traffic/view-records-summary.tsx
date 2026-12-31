import Link from "next/link";
import type { analyticsQueries } from "@/lib/server-queries";
import { OTHER_SOURCES } from "@/modules/analytics";
import { BarRow } from "./bar-row";
import { deviceLabel, formatCount } from "./traffic-format";
import { TrendChart } from "./trend-chart";

type ViewRecordsSummaryProps = {
  summary: Awaited<ReturnType<typeof analyticsQueries.summarizePostViewEvents>>;
  /** 加上一項條件後的網址。 */
  hrefOf: (changes: Record<string, string>) => string;
};

type Item = { key: string; label: string; count: number; href?: string };

function Breakdown({ id, title, items, total }: { id: string; title: string; items: Item[]; total: number }) {
  const max = Math.max(...items.map(({ count }) => count));
  return (
    <section aria-labelledby={id} className="admin-card p-5">
      <h3 id={id} className="font-semibold text-primary">{title}</h3>
      <ul className="mt-2">
        {items.map(({ key, label, count, href }) => {
          const row = <BarRow label={label} value={count} max={max} total={total} />;
          return (
            <li key={key}>
              {href
                ? <Link href={href as never} scroll={false} className="block min-h-11 rounded-lg px-2 py-2.5 hover:bg-base-100">{row}</Link>
                : <div className="px-2 py-2.5">{row}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 單篇文章的瀏覽摘要；點選來源、裝置或日期可篩選摘要與逐筆資料。 */
export function ViewRecordsSummary({ summary, hrefOf }: ViewRecordsSummaryProps) {
  const { views, visitors, sources, devices, days, daysTruncated } = summary;
  return (
    <section aria-labelledby="view-summary" className="space-y-6">
      <div className="admin-card p-5">
        <h2 id="view-summary" className="text-lg font-semibold text-primary">瀏覽摘要</h2>
        <p className="mt-1 text-sm text-base-300">資料由本站記錄，計算方式不同，可能與 GA4 不同。點來源、裝置或日期可篩選。</p>
        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4">
          {[{ label: "瀏覽次數", value: views }, { label: "不重複訪客", value: visitors }].map(({ label, value }) => (
            <div key={label}>
              <dt className="text-sm text-base-300">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold text-primary">{formatCount(value)}</dd>
            </div>
          ))}
        </dl>
      </div>
      {views === 0 ? <p className="admin-card p-5 text-sm text-base-300">這段期間沒有符合條件的瀏覽。</p> : (
        <>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Breakdown
              id="view-sources"
              title="來源"
              total={views}
              items={sources.map(({ source, name, count }) => ({
                key: source, label: name, count, href: source === OTHER_SOURCES ? undefined : hrefOf({ source }),
              }))}
            />
            <Breakdown
              id="view-devices"
              title="裝置"
              total={views}
              items={devices.map(({ deviceType, count }) => ({
                key: deviceType, label: deviceLabel(deviceType.toLowerCase()), count, href: hrefOf({ deviceType }),
              }))}
            />
          </div>
          <section aria-labelledby="view-trend" className="admin-card p-5">
            <h3 id="view-trend" className="font-semibold text-primary">每日趨勢</h3>
            <p className="text-sm text-base-300">依台北時間分日{daysTruncated ? `；期間較長，只列最後 ${days.length} 天` : ""}</p>
            <TrendChart
              points={days.map(({ date, count }) => ({ date, value: count }))}
              name="每日趨勢"
              dateLabel="日期"
              valueLabel="瀏覽次數"
              hrefOf={(date) => hrefOf({ date })}
            />
          </section>
        </>
      )}
    </section>
  );
}
