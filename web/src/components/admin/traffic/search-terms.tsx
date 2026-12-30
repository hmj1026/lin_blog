import { AdminTable } from "@/components/admin/table";
import { trafficReportQueries } from "@/lib/server-queries";
import { createSearchLookup, type ReportDays } from "@/modules/traffic-reports/client";
import { ReportProblem } from "./report-problem";
import { formatCount } from "./traffic-format";

/** 文章目前網址的搜尋成效；網址由伺服器依文章代稱組出，不取自網址參數。 */
export async function SearchTerms({ url, days }: { url: string; days: ReportDays }) {
  const pages = await trafficReportQueries.getSearchPages({ days });
  if (pages.status !== "ok") return <ReportProblem name="Search Console" report={pages} />;
  const page = createSearchLookup(pages.rows)(url);
  if (!page) return <p className="text-sm text-base-300">這段期間沒有搜尋曝光。最近兩三天的資料 Google 可能尚未提供。</p>;

  const queries = await trafficReportQueries.getSearchQueries({ days, page: page.page });
  return (
    <div className="space-y-2">
      <p className="text-sm text-base-300">
        曝光 {formatCount(page.impressions)}　點擊 {formatCount(page.clicks)}　平均排名 {page.position.toFixed(1)}
      </p>
      {queries.status !== "ok" ? <ReportProblem name="搜尋字詞" report={queries} /> : (
        <AdminTable ariaLabel="搜尋字詞資料表">
          <thead className="bg-base-100 text-left text-base-300">
            <tr>
              <th className="px-3 py-2">搜尋字詞</th>
              <th className="whitespace-nowrap px-2 py-2 text-right">曝光</th>
              <th className="whitespace-nowrap px-2 py-2 text-right">點擊</th>
              <th className="whitespace-nowrap px-2 py-2 text-right">排名</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {queries.rows.map((row) => (
              <tr key={row.query} className="border-t border-line">
                <td className="px-3 py-2 break-all">{row.query}</td>
                <td className="px-2 py-2 text-right">{formatCount(row.impressions)}</td>
                <td className="px-2 py-2 text-right">{formatCount(row.clicks)}</td>
                <td className="px-2 py-2 text-right">{row.position.toFixed(1)}</td>
              </tr>
            ))}
            {queries.rows.length === 0 ? <tr><td colSpan={4} className="px-3 py-4 text-center text-base-300">字詞太少見，Google 沒有列出</td></tr> : null}
          </tbody>
        </AdminTable>
      )}
      <p className="text-xs text-base-300">最多列出點擊最高的 100 個字詞，罕見字詞不會列出；最近兩三天的資料可能尚未提供。</p>
    </div>
  );
}
