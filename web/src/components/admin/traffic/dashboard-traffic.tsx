import Link from "next/link";
import type { ReactNode } from "react";
import { AdminTable } from "@/components/admin/table";
import { buttonStyles } from "@/components/ui/button-styles";
import { formatTaipeiDateTime } from "@/lib/format";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { describeGa4Source } from "@/modules/analytics";
import { analyzeTraffic, type ArticleSummary, type TrafficAnalysis } from "@/modules/traffic-reports/client";
import { ChannelBreakdown } from "./channel-breakdown";
import { loadAdvice, type LoadedAdvice } from "./load-advice";
import { ReportProblem } from "./report-problem";
import { SessionTrend } from "./session-trend";
import { channelLabel, formatCount, formatPercent, formatShare, NO_DATA } from "./traffic-format";
import { trafficHref } from "./traffic-params";

const DAYS = 28;
/** 進站少於這個次數時，比率與排行沒有參考價值，只顯示累積中。 */
const MIN_SITE_SESSIONS = 30;
const HOT_ARTICLES = 5;
const MAX_SUGGESTIONS = 3;

function SummaryCard({ note, children }: { note?: string; children: ReactNode }) {
  return (
    <section aria-labelledby="dashboard-traffic" className="admin-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="dashboard-traffic" className="text-lg font-semibold text-primary">近 {DAYS} 天流量</h2>
          {note ? <p className="text-sm text-base-300">{note}</p> : null}
        </div>
        <Link href={trafficHref({}, {}) as never} className={buttonStyles({ variant: "primary", size: "sm" })}>查看完整流量分析</Link>
      </div>
      {children}
    </section>
  );
}

function Highlights({ analysis: { total, previous, channels } }: { analysis: TrafficAnalysis }) {
  const top = channels[0];
  const items = [
    { label: "進站次數", value: formatCount(total.sessions), note: `前期 ${formatCount(previous.sessions)}` },
    { label: "互動率", value: formatPercent(total.engagementRate), note: `前期 ${formatPercent(previous.engagementRate)}` },
    { label: "讀者行動", value: formatCount(total.keyEvents), note: `前期 ${formatCount(previous.keyEvents)}・聯絡送出＋電子報申請` },
    { label: "最大來源", value: channelLabel(top.channel), note: `占 ${formatShare(top.sessions, total.sessions)}` },
  ];
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-line pt-4 lg:grid-cols-4">
      {items.map(({ label, value, note }) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm text-base-300">{label}</dt>
          <dd className="mt-1 text-2xl font-semibold text-primary">{value}</dd>
          <dd className="text-xs text-base-300">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 開啟流量分析並展開這篇文章的側欄。 */
function ArticleLink({ id, title }: { id: string; title?: string }) {
  return (
    <Link href={trafficHref({}, { post: id }) as never} className="font-semibold text-primary underline decoration-line underline-offset-4 hover:decoration-current">
      {title}
    </Link>
  );
}

type Titles = Map<string, string>;

function HotArticles({ articles, titles }: { articles: ArticleSummary[]; titles: Titles }) {
  return (
    <section aria-labelledby="dashboard-hot" className="admin-card p-5">
      <h2 id="dashboard-hot" className="text-lg font-semibold text-primary">熱門文章</h2>
      <p className="text-sm text-base-300">依進站次數，點標題看單篇來源</p>
      <AdminTable ariaLabel="熱門文章資料表" className="mt-3" tableClassName="w-full">
        <thead className="bg-base-100 text-left text-base-300">
          <tr>
            <th className="px-3 py-2">文章</th>
            <th className="px-3 py-2 max-sm:hidden">主要來源</th>
            <th className="whitespace-nowrap px-3 py-2 text-right">進站</th>
            <th className="whitespace-nowrap px-3 py-2 text-right">互動率</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {articles.map((article) => (
            <tr key={article.id} className="border-t border-line">
              <td className="px-3 py-2.5">
                <ArticleLink id={article.id} title={titles.get(article.id)} />
                <span className="block text-xs text-base-300 sm:hidden">{article.mainSource ?? NO_DATA}</span>
              </td>
              <td className="px-3 py-2.5 break-all max-sm:hidden">{article.mainSource ?? NO_DATA}</td>
              <td className="px-3 py-2.5 text-right font-semibold text-primary">{formatCount(article.sessions)}</td>
              <td className="px-3 py-2.5 text-right">{formatPercent(article.engagementRate)}</td>
            </tr>
          ))}
          {articles.length === 0 ? <tr><td colSpan={4} className="px-3 py-4 text-center text-base-300">這段期間沒有讀者從文章進站</td></tr> : null}
        </tbody>
      </AdminTable>
    </section>
  );
}

function SuggestedArticles({ articles, titles, advice }: { articles: ArticleSummary[]; titles: Titles; advice: LoadedAdvice }) {
  const suggested = articles.flatMap(({ id }) => {
    const item = advice.byArticle.get(id);
    return item?.status === "suggested" ? [{ id, ...item }] : [];
  }).slice(0, MAX_SUGGESTIONS);
  const judged = articles.some(({ id }) => advice.byArticle.get(id)?.status !== "insufficient");
  return (
    <section aria-labelledby="dashboard-advice" className="admin-card p-5">
      <h2 id="dashboard-advice" className="text-lg font-semibold text-primary">建議檢查的文章</h2>
      <p className="text-sm text-base-300">
        最多列出 {MAX_SUGGESTIONS} 篇，進站多的優先；進站太少的文章不判斷
        {advice.searchMissing ? "。目前讀不到 Search Console，未判斷搜尋點擊率" : null}
      </p>
      {suggested.length === 0 ? <p className="mt-4 text-sm text-primary">{judged ? "目前沒有需要優先檢查的文章。" : "每篇文章的進站次數都還不夠，先不判斷。"}</p> : (
        <ul className="mt-2 divide-y divide-line text-sm">
          {suggested.map(({ id, suggestion, reason }) => (
            <li key={id} className="space-y-1 py-3">
              <ArticleLink id={id} title={titles.get(id)} />
              <p className="text-base-300">{reason}</p>
              <p className="font-semibold text-brand">{suggestion}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 儀表板的近 28 天流量；與流量分析頁使用同一份明細，數字相同。 */
export async function DashboardTraffic() {
  const published = postsQueries.listPublishedWithFormerSlugs();
  const [report, articles, advice] = await Promise.all([
    trafficReportQueries.getSessions({ days: DAYS }),
    published,
    published.then(loadAdvice),
  ]);
  if (report.status !== "ok") {
    return <SummaryCard><div className="mt-3"><ReportProblem name="Google Analytics（GA4）" report={report} /></div></SummaryCard>;
  }

  const { rows, period } = report;
  const analysis = analyzeTraffic({ rows, period, days: DAYS, articles, sourceName: describeGa4Source });
  const note = `資料更新至 ${period.endDate}，讀取時間 ${formatTaipeiDateTime(report.fetchedAt)}`;
  if (analysis.total.sessions < MIN_SITE_SESSIONS) {
    return (
      <SummaryCard note={note}>
        <p className="mt-4 text-sm text-base-300">
          GA4 資料累積中，目前 {formatCount(analysis.total.sessions)} 次進站。累積滿 {MIN_SITE_SESSIONS} 次後，這裡會顯示流量摘要和建議檢查的文章。
        </p>
      </SummaryCard>
    );
  }

  const titles: Titles = new Map(articles.map(({ id, title }) => [id, title]));
  const ranked = analysis.articles.filter(({ sessions }) => sessions > 0).toSorted((a, b) => b.sessions - a.sessions);
  return (
    <>
      <SummaryCard note={note}><Highlights analysis={analysis} /></SummaryCard>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <SessionTrend trend={analysis.trend} total={analysis.total.sessions} previousTotal={analysis.previous.sessions} scope="全部管道" weekly={false} />
        <ChannelBreakdown channels={analysis.channels} params={{}} onDashboard />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <HotArticles articles={ranked.slice(0, HOT_ARTICLES)} titles={titles} />
        {advice ? <SuggestedArticles articles={ranked} titles={titles} advice={advice} /> : null}
      </div>
    </>
  );
}
