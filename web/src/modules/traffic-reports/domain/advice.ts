import { createArticleLookup, isCurrent, summarize, type TrackedArticle } from "./analysis";
import type { ReportPeriod, SearchMetrics, SessionRow } from "./report";

/** 固定以近 28 天判斷，不隨畫面選取的期間改變。 */
export const ADVICE_DAYS = 28;

/** 可調整的判斷門檻；除了進站次數，單位都是百分比或百分點。 */
export type AdviceRules = {
  minSessions: number;
  /** 點擊率低於全站點擊率的這個比例。 */
  clickRateRatio: number;
  engagementBelow: number;
  aiShare: number;
  socialShare: number;
  searchShare: number;
  engagementAbove: number;
};

export const DEFAULT_ADVICE_RULES: AdviceRules = {
  minSessions: 30,
  clickRateRatio: 80,
  engagementBelow: 10,
  aiShare: 30,
  socialShare: 60,
  searchShare: 15,
  engagementAbove: 5,
};

/** 進站太少時不判斷；fine 代表沒有符合任何條件。 */
export type ArticleAdvice =
  | { status: "insufficient" }
  | { status: "fine" }
  | { status: "suggested"; suggestion: string; reason: string };

type Search = Pick<SearchMetrics, "clicks" | "impressions">;
const NO_SEARCH: Search = { clicks: 0, impressions: 0 };

/** 轉成百分比並去除浮點誤差，門檻剛好相等時才不會誤判。 */
const percent = (ratio: number) => Math.round(ratio * 1e6) / 1e4;
const whole = (ratio: number) => `${Math.round(ratio * 100)}%`;
const oneDecimal = (ratio: number) => `${(ratio * 100).toFixed(1)}%`;

type Facts = {
  sessions: number;
  engagementRate: number;
  share: (channel: string) => number;
  search: Search;
};
type SiteFacts = { engagementRate: number; averageSessions: number; averageImpressions: number; clickRate: number };

/** 由上到下，符合第一項就採用。 */
function suggest({ sessions, engagementRate, share, search }: Facts, site: SiteFacts, rules: AdviceRules): ArticleAdvice {
  const clickRate = search.impressions ? search.clicks / search.impressions : 0;
  if (search.impressions > site.averageImpressions && percent(clickRate / site.clickRate) < rules.clickRateRatio) {
    return {
      status: "suggested", suggestion: "檢查標題與搜尋描述",
      reason: `搜尋曝光高，但點擊率 ${oneDecimal(clickRate)}，低於全站 ${oneDecimal(site.clickRate)}`,
    };
  }
  if (percent(site.engagementRate - engagementRate) >= rules.engagementBelow) {
    return {
      status: "suggested", suggestion: "檢查開頭是否回答讀者的問題",
      reason: `互動率 ${whole(engagementRate)}，低於全站 ${whole(site.engagementRate)}`,
    };
  }
  const ai = share("AI Assistant");
  if (percent(ai) >= rules.aiShare) {
    return { status: "suggested", suggestion: "保留清楚的定義與重點，定期更新", reason: `${whole(ai)} 的讀者來自 AI 助理` };
  }
  const [social, organic] = [share("Organic Social"), share("Organic Search")];
  if (percent(social) > rules.socialShare && percent(organic) < rules.searchShare) {
    return {
      status: "suggested", suggestion: "補上搜尋字詞、常見問題與小標",
      reason: `${whole(social)} 來自社群，搜尋只有 ${whole(organic)}`,
    };
  }
  if (percent(engagementRate - site.engagementRate) >= rules.engagementAbove && sessions < site.averageSessions) {
    return {
      status: "suggested", suggestion: "再發一次社群，補內部連結",
      reason: `互動率 ${whole(engagementRate)} 高於全站，但進站只有 ${sessions} 次`,
    };
  }
  return { status: "fine" };
}

/**
 * 判斷每篇公開文章該檢查什麼。互動率與全站全部頁面比較；進站、曝光與點擊率的平均只計公開文章。
 * 沒有搜尋資料時傳入空的 Map，略過點擊率條件。
 */
export function adviseArticles(input: {
  rows: SessionRow[];
  period: ReportPeriod;
  articles: TrackedArticle[];
  search: ReadonlyMap<string, Search>;
  rules: AdviceRules;
}): Map<string, ArticleAdvice> {
  const { articles, search, rules } = input;
  const current = input.rows.filter((row) => isCurrent(row, input.period));
  const byArticle = Map.groupBy(current, createArticleLookup(articles));
  const summaries = articles.map(({ id }) => {
    const rows = byArticle.get(id) ?? [];
    return { id, rows, ...summarize(rows), search: search.get(id) ?? NO_SEARCH };
  });
  const total = (pick: (summary: (typeof summaries)[number]) => number) => summaries.reduce((sum, item) => sum + pick(item), 0);
  const impressions = total((item) => item.search.impressions);
  const site: SiteFacts = {
    engagementRate: summarize(current).engagementRate ?? 0,
    averageSessions: total((item) => item.sessions) / articles.length,
    averageImpressions: impressions / articles.length,
    clickRate: impressions ? total((item) => item.search.clicks) / impressions : 0,
  };

  return new Map(summaries.map(({ id, rows, sessions, engagementRate, search: found }) => {
    if (engagementRate === null || sessions < rules.minSessions) return [id, { status: "insufficient" }];
    const share = (channel: string) => summarize(rows.filter((row) => row.channel === channel)).sessions / sessions;
    return [id, suggest({ sessions, engagementRate, share, search: found }, site, rules)];
  }));
}
