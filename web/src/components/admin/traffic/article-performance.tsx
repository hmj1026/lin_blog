import Link from "next/link";
import type { ReactNode } from "react";
import { AdminTable } from "@/components/admin/table";
import { ADVICE_DAYS, type ArticleAdvice, type SessionSummary, type TrafficAnalysis } from "@/modules/traffic-reports/client";
import type { LoadedAdvice } from "./load-advice";
import { formatCount, formatDuration, formatPercent, NO_DATA } from "./traffic-format";
import { readSort, SORT_LABELS, trafficHref, type SortKey, type TrafficParams } from "./traffic-params";

/** 手機與平板改為直向排列，欄名由 data-label 顯示。 */
const ROW = "border-t border-line max-lg:grid max-lg:grid-cols-2 max-lg:gap-x-4 max-lg:gap-y-2 max-lg:p-3";
const CELL = "lg:px-3 lg:py-3 max-lg:before:block max-lg:before:text-xs max-lg:before:font-normal max-lg:before:text-base-300 max-lg:before:content-[attr(data-label)]";
const NUMBER_CELL = `${CELL} tabular-nums lg:text-right`;

type SortProps = { field: SortKey; params: TrafficParams };

/** 再點一次目前的欄位會改變方向。 */
function SortLink({ field, params, className = "" }: SortProps & { className?: string }) {
  const { key, ascending } = readSort(params);
  const active = key === field;
  return (
    <Link
      href={trafficHref(params, { sort: field, order: active && !ascending ? "asc" : undefined }) as never}
      scroll={false}
      className={`whitespace-nowrap hover:underline ${active ? "font-semibold text-primary" : ""} ${className}`}
    >
      {SORT_LABELS[field]}
      {active ? <><span aria-hidden="true">{ascending ? " ↑" : " ↓"}</span><span className="sr-only">（{ascending ? "由少到多" : "由多到少"}）</span></> : null}
    </Link>
  );
}

function SortHeader({ field, params }: SortProps) {
  const { key, ascending } = readSort(params);
  return (
    <th className="px-3 py-3 text-right" aria-sort={key === field ? (ascending ? "ascending" : "descending") : undefined}>
      <SortLink field={field} params={params} />
    </th>
  );
}

function SummaryRow({ heading, source, summary }: { heading: ReactNode; source: string | null; summary: SessionSummary }) {
  return (
    <tr className={ROW}>
      <td className="max-lg:col-span-2 lg:px-3 lg:py-3">{heading}</td>
      <td data-label="進站次數" className={`${NUMBER_CELL} font-semibold text-primary`}>{formatCount(summary.sessions)}</td>
      <td data-label="主要來源" className={`${CELL} break-all`}>{source ?? NO_DATA}</td>
      <td data-label="互動率" className={NUMBER_CELL}>{formatPercent(summary.engagementRate)}</td>
      <td data-label="平均互動時間" className={`${NUMBER_CELL} whitespace-nowrap`}>{formatDuration(summary.averageSeconds)}</td>
      <td data-label="讀者行動" className={NUMBER_CELL}>{formatCount(summary.keyEvents)}</td>
    </tr>
  );
}

function AdviceNote({ advice }: { advice?: ArticleAdvice }) {
  if (advice?.status === "insufficient") return <span className="block text-xs text-base-300">資料還不夠，先不判斷</span>;
  if (advice?.status === "suggested") return <span className="block text-xs text-brand">建議：{advice.suggestion}</span>;
  return null;
}

type ArticlePerformanceProps = { analysis: TrafficAnalysis; advice: LoadedAdvice | null; titles: Map<string, string>; params: TrafficParams };

/** 每篇公開文章的進站成效；其他頁面另列一列，加總才會等於上方的進站次數。 */
export function ArticlePerformance({ analysis, advice, titles, params }: ArticlePerformanceProps) {
  const { key, ascending } = readSort(params);
  // 沒有進站而算不出的比率，不論升冪或降冪都排在最後
  const articles = analysis.articles.toSorted((a, b) => {
    const [left, right] = [a[key], b[key]];
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return ascending ? left - right : right - left;
  });

  return (
    <section aria-labelledby="traffic-articles" className="admin-card p-5">
      <h2 id="traffic-articles" className="text-lg font-semibold text-primary">文章表現</h2>
      <p className="text-sm text-base-300">只計算從該文章進站的讀者。點文章標題，看來源、搜尋字詞和分享連結</p>
      <p className="text-sm text-base-300">
        {advice ? `建議一律依近 ${ADVICE_DAYS} 天的全部管道判斷` : `讀不到近 ${ADVICE_DAYS} 天的資料，暫時無法判斷建議`}
        {advice?.searchMissing ? "；目前讀不到 Search Console，未判斷搜尋點擊率" : null}
      </p>
      <nav aria-label="文章排序" className="mt-3 flex flex-wrap items-center gap-x-4 text-sm text-base-300 lg:hidden">
        排序
        {(Object.keys(SORT_LABELS) as SortKey[]).map((field) => <SortLink key={field} field={field} params={params} className="inline-flex min-h-11 items-center" />)}
      </nav>
      <AdminTable ariaLabel="文章表現資料表" className="mt-3" tableClassName="w-full max-lg:block">
        <thead className="bg-base-100 text-left text-base-300 max-lg:hidden">
          <tr>
            <th className="px-3 py-3">文章</th>
            <SortHeader field="sessions" params={params} />
            <th className="px-3 py-3">主要來源</th>
            <SortHeader field="engagementRate" params={params} />
            <SortHeader field="averageSeconds" params={params} />
            <SortHeader field="keyEvents" params={params} />
          </tr>
        </thead>
        <tbody className="max-lg:block">
          {articles.map((article) => {
            const href = trafficHref(params, { post: article.id }) as never;
            const title = titles.get(article.id);
            return (
              <SummaryRow
                key={article.id}
                heading={<>
                  <Link href={href} scroll={false} className="font-semibold text-primary underline decoration-line underline-offset-4 hover:decoration-current">
                    {title}
                  </Link>
                  <Link href={href} scroll={false} aria-label={`查看成效：${title}`} className="ml-2 inline-block whitespace-nowrap py-1 text-sm text-primary underline underline-offset-4">
                    查看成效
                  </Link>
                  <AdviceNote advice={advice?.byArticle.get(article.id)} />
                </>}
                source={article.mainSource}
                summary={article}
              />
            );
          })}
          <SummaryRow heading={<span className="text-base-300">首頁與其他頁面</span>} source={null} summary={analysis.otherPages} />
        </tbody>
      </AdminTable>
    </section>
  );
}
