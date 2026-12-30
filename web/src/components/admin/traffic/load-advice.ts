import { trafficReportQueries } from "@/lib/server-queries";
import { contentPath, getSiteUrl } from "@/lib/utils/url";
import { ADVICE_DAYS, adviseArticles, createSearchLookup, type ArticleAdvice } from "@/modules/traffic-reports/client";
import type { TrafficArticle } from "./article-detail";

export type LoadedAdvice = {
  byArticle: Map<string, ArticleAdvice>;
  /** 讀不到 Search Console 時不判斷搜尋點擊率，其餘條件照常。 */
  searchMissing: boolean;
};

/** 近 28 天的文章建議；讀不到 GA4 時為 null。 */
export async function loadAdvice(articles: TrafficArticle[]): Promise<LoadedAdvice | null> {
  const [sessions, pages, rules] = await Promise.all([
    trafficReportQueries.getSessions({ days: ADVICE_DAYS }),
    trafficReportQueries.getSearchPages({ days: ADVICE_DAYS }),
    trafficReportQueries.getAdviceRules(),
  ]);
  if (sessions.status !== "ok") return null;

  const findPage = createSearchLookup(pages.status === "ok" ? pages.rows : []);
  // 改過代稱的文章合併新舊網址，與進站次數的計算方式相同
  const search = new Map(articles.map(({ id, slug, formerSlugs, type }) => {
    const found = [slug, ...formerSlugs].flatMap((value) => findPage(`${getSiteUrl()}${contentPath(value, type)}`) ?? []);
    return [id, {
      clicks: found.reduce((sum, page) => sum + page.clicks, 0),
      impressions: found.reduce((sum, page) => sum + page.impressions, 0),
    }] as const;
  }));
  return {
    byArticle: adviseArticles({ rows: sessions.rows, period: sessions.period, articles, search, rules }),
    searchMissing: pages.status !== "ok",
  };
}
