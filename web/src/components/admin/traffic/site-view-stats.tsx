import Link from "next/link";
import { AdminTable } from "@/components/admin/table";
import { buttonStyles } from "@/components/ui/button-styles";
import { parseDate } from "@/lib/admin-search-params";
import { formatTaipeiDateTime } from "@/lib/format";
import { analyticsQueries, postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { postPath } from "@/lib/utils/url";
import { readDays, type TrafficParams } from "./traffic-params";

const FILTERS = ["category", "tag", "publishedFrom", "publishedTo"];

/** 網站自己記錄的文章瀏覽；不需 Google 權限，讀不到 GA4 或已套用篩選時預設展開。 */
export async function SiteViewStats({ params, canAudit }: { params: TrafficParams; canAudit: boolean }) {
  const days = readDays(params);
  const [list, categories, tags, ga4] = await Promise.all([
    analyticsQueries.listPostAnalyticsSummary({
      days,
      categoryId: params.category || undefined,
      tagId: params.tag || undefined,
      publishedFrom: parseDate(params.publishedFrom),
      publishedTo: parseDate(params.publishedTo, true),
    }),
    postsQueries.listAllCategories(),
    postsQueries.listAllTags(),
    trafficReportQueries.getSessions({ days }),
  ]);
  const growthCount = list.filter((row) => (row.percentChange ?? 0) > 0).length;
  const declineCount = list.filter((row) => (row.percentChange ?? 0) < 0).length;
  const kept = Object.entries(params).filter(([key]) => !FILTERS.includes(key) && key !== "post");

  return (
    <details className="admin-card p-5" open={ga4.status !== "ok" || FILTERS.some((key) => params[key])}>
      <summary className="cursor-pointer text-lg font-semibold text-primary">本站瀏覽紀錄（非 GA4）</summary>
      <p className="mt-1 text-sm text-base-300">
        網站自己記錄的文章瀏覽，最近 {days} 天（含今天）。計算方式與 GA4 的進站次數不同，兩者數字不會相同。
      </p>

      <form method="get" className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="本站瀏覽紀錄篩選">
        {kept.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <label className="grid gap-1 text-sm font-semibold">分類<select name="category" aria-label="分類篩選" defaultValue={params.category ?? ""} className="admin-input"><option value="">全部分類</option>{categories.filter((item) => !item.deletedAt).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">標籤<select name="tag" aria-label="標籤篩選" defaultValue={params.tag ?? ""} className="admin-input"><option value="">全部標籤</option>{tags.filter((item) => !item.deletedAt).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">發布起日<input name="publishedFrom" type="date" defaultValue={params.publishedFrom ?? ""} className="admin-input" /></label>
        <label className="grid gap-1 text-sm font-semibold">發布迄日<input name="publishedTo" type="date" defaultValue={params.publishedTo ?? ""} className="admin-input" /></label>
        <div className="flex items-end"><button type="submit" className={buttonStyles({ variant: "primary" })}>套用篩選</button></div>
      </form>

      <p className="mt-4 text-sm font-semibold text-primary">成長 {growthCount} 篇・衰退 {declineCount} 篇</p>
      <AdminTable stickyActions ariaLabel="本站瀏覽紀錄資料表" className="mt-3">
        <thead className="bg-base-100 text-left text-base-300">
          <tr>
            <th className="px-4 py-3">文章</th>
            <th className="px-4 py-3">瀏覽</th>
            <th className="px-4 py-3">不重複</th>
            <th className="px-4 py-3">前期比較</th>
            <th className="px-4 py-3">主要來源</th>
            <th className="px-4 py-3">最後瀏覽</th>
            <th className="px-4 py-3">動作</th>
          </tr>
        </thead>
        <tbody>
          {list.map((row) => (
            <tr key={row.postId} className="border-t border-line">
              <td className="px-4 py-3">
                <div className="font-semibold text-primary">{row.title}</div>
                <div className="text-xs text-base-300">/{row.slug}</div>
              </td>
              <td className="px-4 py-3 font-semibold text-primary"><div>{row.views}</div><div className="text-xs font-normal text-base-300">每日平均 {(row.views / days).toFixed(1)} 次</div></td>
              <td className="px-4 py-3 font-semibold text-primary">{row.uniqueCount}</td>
              <td className="px-4 py-3 text-base-300">
                <div>{row.previousViews} 次</div>
                <div className="text-xs">
                  {row.percentChange === null ? "新增流量" : `${row.percentChange >= 0 ? "+" : ""}${row.percentChange}%`}
                </div>
              </td>
              <td className="px-4 py-3 text-base-300">
                {row.sources[0] ? `${row.sources[0].name} ${row.views > 0 ? Math.round((row.sources[0].count / row.views) * 100) : 0}%` : "-"}
              </td>
              <td className="px-4 py-3 text-base-300">{row.lastViewedAt ? formatTaipeiDateTime(row.lastViewedAt) : "-"}</td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <a href={postPath(row.slug)} target="_blank" rel="noreferrer" className={buttonStyles({ variant: "outline", size: "sm" })}>查看文章 <span aria-hidden="true">↗</span></a>
                  {canAudit ? (
                    <Link href={`/admin/analytics/posts/${row.postId}?days=${days}`} className={buttonStyles({ variant: "secondary", size: "sm" })}>訪客瀏覽明細</Link>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
          {list.length === 0 ? <tr><td colSpan={7} className="px-4 py-6 text-center text-base-300">目前沒有統計資料</td></tr> : null}
        </tbody>
      </AdminTable>
    </details>
  );
}
