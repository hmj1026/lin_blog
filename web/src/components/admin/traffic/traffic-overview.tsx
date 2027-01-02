import { formatTaipeiDateTime } from "@/lib/format";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { describeGa4Source } from "@/modules/analytics";
import { analyzeArticle, analyzeTraffic } from "@/modules/traffic-reports/client";
import { ArticleDetail } from "./article-detail";
import { ArticleDrawer } from "./article-drawer";
import { ArticlePerformance } from "./article-performance";
import { BarRow } from "./bar-row";
import { ChannelBreakdown } from "./channel-breakdown";
import { ChannelSelect } from "./channel-select";
import { loadAdvice } from "./load-advice";
import { ReportProblem } from "./report-problem";
import { SessionTrend } from "./session-trend";
import { channelLabel, deviceLabel } from "./traffic-format";
import { readDays, trafficHref, type TrafficParams } from "./traffic-params";

/** 管道選單；讀不到 GA4 時不顯示。 */
export async function ChannelFilter({ params }: { params: TrafficParams }) {
  const report = await trafficReportQueries.getSessions({ days: readDays(params) });
  if (report.status !== "ok") return null;
  // 網址指定的管道可能在這段期間沒有資料，仍須列出才看得到目前的篩選
  const channels = new Set([...report.rows.map((row) => row.channel), ...(params.channel ? [params.channel] : [])]);
  return <ChannelSelect params={params} options={[...channels].map((value) => ({ value, label: channelLabel(value) }))} />;
}

/** Search Console 無法使用時的提示；文章側欄的搜尋字詞也會顯示原因。 */
export async function SearchConsoleNotice({ params }: { params: TrafficParams }) {
  const report = await trafficReportQueries.getSearchPages({ days: readDays(params) });
  if (report.status === "ok") return null;
  return <div className="admin-card p-5"><ReportProblem name="Search Console" report={report} /></div>;
}

/** GA4 的管道、趨勢、文章與裝置；全部由同一份明細計算。 */
export async function TrafficOverview({ params, canAudit, canEditPosts = false }: { params: TrafficParams; canAudit: boolean; canEditPosts?: boolean }) {
  const days = readDays(params);
  const published = postsQueries.listPublishedWithFormerSlugs();
  const [report, articles, advice] = await Promise.all([
    trafficReportQueries.getSessions({ days }),
    published,
    published.then(loadAdvice),
  ]);
  if (report.status !== "ok") {
    return <div className="admin-card p-5"><ReportProblem name="Google Analytics（GA4）" report={report}>仍可查看下方的本站瀏覽紀錄（非 GA4）。</ReportProblem></div>;
  }

  const { rows, period } = report;
  const analysis = analyzeTraffic({ rows, period, days, channel: params.channel, articles, sourceName: describeGa4Source });
  const selected = articles.find((article) => article.id === params.post);
  const maxDevice = analysis.devices[0]?.sessions ?? 0;

  return (
    <div className="space-y-6">
      <p className="text-sm text-base-300">
        {period.startDate} 至 {period.endDate}，讀取時間 {formatTaipeiDateTime(report.fetchedAt)}，約每小時更新；最近一兩天的資料可能尚未完整。跨日工作階段或 GA4 資料門檻可能使數字與 GA4 後台略有差異。
      </p>
      {analysis.channels.length === 0 ? <p className="admin-card p-5 text-sm text-base-300">GA4 在這段期間還沒有進站資料。</p> : (
        <ChannelBreakdown channels={analysis.channels} params={params} />
      )}
      <SessionTrend
        trend={analysis.trend}
        total={analysis.total.sessions}
        previousTotal={analysis.previous.sessions}
        scope={params.channel ? channelLabel(params.channel) : "全部管道"}
        weekly={analysis.trend.length < days}
      />
      <ArticlePerformance analysis={analysis} advice={advice} titles={new Map(articles.map(({ id, title }) => [id, title]))} params={params} />
      <details className="admin-card p-5">
        <summary className="cursor-pointer font-semibold text-primary">使用裝置</summary>
        <ul className="mt-4 space-y-3">
          {analysis.devices.map(({ device, sessions }) => (
            <li key={device}><BarRow label={deviceLabel(device)} title={device} value={sessions} max={maxDevice} total={analysis.total.sessions} /></li>
          ))}
          {analysis.devices.length === 0 ? <li className="text-sm text-base-300">這段期間沒有資料。</li> : null}
        </ul>
      </details>
      {selected ? (
        <ArticleDrawer key={selected.id} title={selected.title} closeHref={trafficHref(params, { post: undefined })}>
          <ArticleDetail
            article={selected}
            analysis={analyzeArticle({ rows, period, article: selected, articles, sourceName: describeGa4Source })}
            days={days}
            advice={advice?.byArticle.get(selected.id)}
            editHref={canEditPosts ? (selected.type === "CASE" ? `/admin/cases/${selected.id}` : `/admin/posts/${selected.id}`) : undefined}
            auditHref={canAudit ? `/admin/analytics/posts/${selected.id}?days=${days}` : undefined}
          />
        </ArticleDrawer>
      ) : null}
    </div>
  );
}
