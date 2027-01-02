import Link from "next/link";
import { AdminTable } from "@/components/admin/table";
import { buttonStyles } from "@/components/ui/button-styles";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { getSiteUrl } from "@/lib/utils/url";
import { describeGa4Source } from "@/modules/analytics";
import { analyzeAllArticles, analyzeArticle, ARTICLE_TODO_LABELS, filterAndSortAllArticles, type AllArticlesGroup, type AllArticlesSortKey, type ArticleTodoKind } from "@/modules/traffic-reports/client";
import { AllArticlesFilters } from "./all-articles-filters";
import { ArticleDetail } from "./article-detail";
import { ArticleDrawer } from "./article-drawer";
import { ReportProblem } from "./report-problem";
import { formatCount, formatPercent } from "./traffic-format";
import { ALL_ARTICLES_SORT_LABELS, allArticlesExportHref, readAllArticlesFilters, readDays, trafficHref, type TrafficParams } from "./traffic-params";

const ROW = "border-t border-line max-lg:grid max-lg:grid-cols-2 max-lg:gap-x-4 max-lg:gap-y-2 max-lg:p-3";
const CELL = "lg:px-3 lg:py-3 max-lg:before:block max-lg:before:text-xs max-lg:before:text-base-300 max-lg:before:content-[attr(data-label)]";
const kinds: ArticleTodoKind[] = ["declining", "low-ctr", "missing-meta", "stale", "no-sessions"];
const metric = (value: number | null, available: boolean, format: (value: number) => string = formatCount) => !available ? "無法讀取" : value === null ? "—" : format(value);
const percent = (value: number) => formatPercent(value);
function GroupTable({ title, groups, ga4, search }: { title: string; groups: AllArticlesGroup[]; ga4: boolean; search: boolean }) {
  return <section className="admin-card min-w-0 p-5"><h3 className="font-semibold">{title}</h3><AdminTable ariaLabel={title}>
    <thead><tr>{[title.includes("類型") ? "類型" : "分類", "篇數", "進站次數", "篇均進站", "平均互動率", "搜尋曝光", "搜尋點擊"].map((label) => <th key={label} className="p-2">{label}</th>)}</tr></thead>
    <tbody>{groups.length === 0 ? <tr><td colSpan={7} className="p-4 text-sm text-base-300">目前沒有可比較的資料。</td></tr> : null}{groups.map((group) => <tr key={group.key} className="border-t border-line">{[group.label, group.count, metric(group.sessions, ga4), metric(group.averageSessions, ga4, (n) => n.toFixed(1)), metric(group.engagementRate, ga4, percent), metric(group.impressions, search), metric(group.clicks, search)].map((value, i) => <td className="p-2" key={i}>{value}</td>)}</tr>)}</tbody>
  </AdminTable></section>;
}
export async function AllArticlesView({ params, canAudit, canEditPosts }: { params: TrafficParams; canAudit: boolean; canEditPosts: boolean }) {
  const days = readDays(params);
  const filters = readAllArticlesFilters(params);
  const [articles, sessionsReport, searchReport, rules] = await Promise.all([postsQueries.listPublishedForAnalysis(), trafficReportQueries.getSessions({ days }), trafficReportQueries.getSearchPages({ days }), trafficReportQueries.getAdviceRules()]);
  const analysis = analyzeAllArticles({ articles, sessions: sessionsReport.status === "ok" ? { rows: sessionsReport.rows, period: sessionsReport.period } : null, search: searchReport.status === "ok" ? searchReport.rows : null, rules, siteUrl: getSiteUrl(), now: new Date() });
  const rows = filterAndSortAllArticles(analysis.rows, filters);
  const categories = [...new Map(articles.flatMap((article) => article.categories.map((category) => [category.id, category] as const))).values()];
  const selected = articles.find((article) => article.id === params.post);
  const { summary, ga4Available: ga4, searchAvailable: search } = analysis;
  const sortLink = (field: AllArticlesSortKey) => <Link href={trafficHref(params, { tab: "articles", sort: field, order: filters.sort === field && !filters.ascending ? "asc" : undefined, post: undefined }) as never} scroll={false} className="whitespace-nowrap hover:underline">{ALL_ARTICLES_SORT_LABELS[field]}{filters.sort === field ? <><span aria-hidden="true">{filters.ascending ? " ↑" : " ↓"}</span><span className="sr-only">（{filters.ascending ? "由少到多" : "由多到少"}）</span></> : null}</Link>;
  return <div className="space-y-6">
    {!ga4 || !search ? <div className="admin-card space-y-2 p-5">{sessionsReport.status !== "ok" ? <ReportProblem name="Google Analytics（GA4）" report={sessionsReport} /> : null}{searchReport.status !== "ok" ? <ReportProblem name="Search Console" report={searchReport} /> : null}<p>以下內容狀態照常顯示，無法讀取的成效欄位不顯示為 0。</p></div> : null}
    {sessionsReport.status === "ok" ? <p className="text-sm text-base-300">{sessionsReport.period.startDate} 至 {sessionsReport.period.endDate}，讀取時間 {formatTaipeiDateTime(sessionsReport.fetchedAt)}。跨日工作階段或 GA4 資料門檻可能使數字與 GA4 後台略有差異。</p> : null}
    <section className="admin-card p-5"><h2 className="text-lg font-semibold">彙總</h2><dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-5">{[["總篇數", formatCount(summary.totalArticles)], ["期間進站次數", metric(summary.sessions, ga4)], ["平均互動率", metric(summary.engagementRate, ga4, percent)], ["搜尋曝光／點擊", `${metric(summary.impressions, search)}／${metric(summary.clicks, search)}`], ["待處理篇數", formatCount(analysis.rows.filter((row) => row.issues.length > 0).length)]].map(([label, value]) => <div key={label} className="min-w-0"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>{!ga4 || !search ? <p className="text-sm text-base-300">待處理篇數不含無法讀取的項目</p> : null}</section>
    <section><h2 className="text-lg font-semibold">待處理清單</h2><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{kinds.map((kind) => <Link key={kind} href={trafficHref(params, { tab: "articles", issue: filters.issue === kind ? undefined : kind, post: undefined }) as never} scroll={false} aria-current={filters.issue === kind ? "true" : undefined} className={filters.issue === kind ? "admin-card p-4 border-brand bg-brand/10 ring-1 ring-brand" : "admin-card p-4 border-line hover:bg-base-100"}>{ARTICLE_TODO_LABELS[kind]}<span className="block font-semibold">{analysis.todoCounts[kind] === null ? "無法讀取" : `${formatCount(analysis.todoCounts[kind])} 篇`}</span></Link>)}</div></section>
    <section><h2 className="mb-3 text-lg font-semibold">分組比較</h2><div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0"><GroupTable title="依內容類型比較" groups={analysis.byType} ga4={ga4} search={search} /><GroupTable title="依分類比較" groups={analysis.byCategory} ga4={ga4} search={search} /></div></section>
    <section className="admin-card min-w-0 p-5"><h2 className="text-lg font-semibold">全部文章總表</h2><div className="mt-3 flex flex-wrap items-end justify-between gap-3"><AllArticlesFilters key={JSON.stringify(filters)} params={params} categories={categories} /><a href={allArticlesExportHref(params)} className={buttonStyles({ variant: "secondary", size: "sm" })}>匯出 CSV</a></div>
      <nav aria-label="全部文章排序" className="mt-3 flex flex-wrap gap-4 lg:hidden">{(Object.keys(ALL_ARTICLES_SORT_LABELS) as AllArticlesSortKey[]).map((field) => <span key={field}>{sortLink(field)}</span>)}</nav>
      <AdminTable ariaLabel="全部文章總表" className="mt-3" tableClassName="w-full max-lg:block"><thead className="max-lg:hidden"><tr><th>標題</th><th>類型與分類</th><th>內容狀態</th>{(Object.keys(ALL_ARTICLES_SORT_LABELS) as AllArticlesSortKey[]).map((field) => <th key={field} aria-sort={filters.sort === field ? (filters.ascending ? "ascending" : "descending") : undefined}>{sortLink(field)}</th>)}</tr></thead><tbody className="max-lg:block">
        {rows.map((row) => <tr key={row.id} className={ROW}><td data-label="標題" className={`${CELL} break-words`}><Link href={trafficHref(params, { tab: "articles", post: row.id }) as never} scroll={false} className="font-semibold underline">{row.title}</Link>{canEditPosts ? <Link className="ml-2 underline" href={(row.type === "CASE" ? `/admin/cases/${row.id}` : `/admin/posts/${row.id}`) as never}>編輯</Link> : null}</td><td data-label="類型與分類" className={CELL}>{row.type === "CASE" ? "實戰案例" : "文章"}／{row.categories.map((category) => category.name).join("、") || "未分類"}</td><td data-label="內容狀態" className={CELL}>{[row.missingCover ? "缺封面" : "", row.missingSeoDescription ? "缺搜尋描述" : "", row.stale ? "超過 180 天未更新" : ""].filter(Boolean).join("、") || "完整"}</td>
          <td data-label="進站次數" className={CELL}>{metric(row.sessions, ga4)}</td><td data-label="較前期變化" className={CELL}>{!ga4 ? "無法讀取" : row.sessionsDelta === null ? "—" : `${row.sessionsDelta > 0 ? "+" : ""}${formatCount(row.sessionsDelta)}（${metric(row.sessionsChangeRate, true, percent)}）`}</td><td data-label="互動率" className={CELL}>{metric(row.engagementRate, ga4, percent)}</td><td data-label="搜尋曝光" className={CELL}>{metric(row.impressions, search)}</td><td data-label="搜尋點擊" className={CELL}>{metric(row.clicks, search)}</td><td data-label="平均排名" className={CELL}>{metric(row.position, search, (n) => n.toFixed(1))}</td><td data-label="最後更新日" className={CELL}>{formatTaipeiDate(row.updatedAt)}</td></tr>)}
        {rows.length === 0 ? <tr><td colSpan={10} className="p-4">沒有符合條件的文章。</td></tr> : null}</tbody></AdminTable></section>
    {selected ? <ArticleDrawer key={selected.id} title={selected.title} closeHref={trafficHref(params, { tab: "articles", post: undefined })}><ArticleDetail article={selected} analysis={sessionsReport.status === "ok" ? analyzeArticle({ rows: sessionsReport.rows, period: sessionsReport.period, article: selected, articles, sourceName: describeGa4Source }) : null} days={days} auditHref={canAudit ? `/admin/analytics/posts/${selected.id}?days=${days}` : undefined} editHref={canEditPosts ? (selected.type === "CASE" ? `/admin/cases/${selected.id}` : `/admin/posts/${selected.id}`) : undefined} /></ArticleDrawer> : null}
  </div>;
}
