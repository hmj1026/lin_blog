// 公開快取不受影響：唯讀匯出
import { readAllArticlesFilters, readDays, type TrafficParams } from "@/components/admin/traffic/traffic-params";
import { csvResponse, type CsvValue } from "@/lib/csv";
import { formatTaipeiDate } from "@/lib/format";
import { logger } from "@/lib/logger";
import { rejectCrossSiteExport } from "@/lib/server/admin-export";
import { guardedRoute } from "@/lib/server/guarded-route";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { getSiteUrl } from "@/lib/utils/url";
import { analyzeAllArticles, buildAllArticlesCsv, filterAndSortAllArticles } from "@/modules/traffic-reports/client";

export const dynamic = "force-dynamic";

async function* toAsyncRows(rows: CsvValue[][]): AsyncGenerator<CsvValue[]> {
  for (const row of rows) yield row;
}

export async function GET(request: Request) {
  return guardedRoute(request, "analytics:view", "admin.analytics.articles_export_failed", async () => {
    const crossSite = rejectCrossSiteExport(request);
    if (crossSite) return crossSite;
    const params: TrafficParams = {};
    for (const [key, value] of new URL(request.url).searchParams) if (value && !params[key]) params[key] = value;
    const days = readDays(params);
    const [articles, sessionsReport, searchReport, rules] = await Promise.all([
      postsQueries.listPublishedForAnalysis(), trafficReportQueries.getSessions({ days }),
      trafficReportQueries.getSearchPages({ days }), trafficReportQueries.getAdviceRules(),
    ]);
    const analysis = analyzeAllArticles({ articles, sessions: sessionsReport.status === "ok" ? { rows: sessionsReport.rows, period: sessionsReport.period } : null,
      search: searchReport.status === "ok" ? searchReport.rows : null, rules, siteUrl: getSiteUrl(), now: new Date() });
    const { header, rows } = buildAllArticlesCsv(filterAndSortAllArticles(analysis.rows, readAllArticlesFilters(params)), analysis);
    return csvResponse(`articles-analysis-${days}d-${formatTaipeiDate(new Date())}.csv`, header, toAsyncRows(rows), (code) => logger.error("admin.analytics.articles_export_interrupted", { code }));
  });
}
