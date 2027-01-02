import { formatTaipeiDate } from "@/lib/format";
import { contentPath } from "@/lib/utils/url";
import { createArticleLookup, createSearchLookup, isCurrent, summarize } from "./analysis";
import type { AdviceRules } from "./advice";
import type { ReportPeriod, SearchPageRow, SessionRow } from "./report";

export const STALE_ARTICLE_DAYS = 180;
export const DECLINING_MIN_PREVIOUS_SESSIONS = 10;
export const DECLINING_DROP_RATIO = 0.2;
export const UNCATEGORIZED_KEY = "__uncategorized__";
export type ArticleTodoKind = "declining" | "low-ctr" | "missing-meta" | "stale" | "no-sessions";
export const ARTICLE_TODO_LABELS: Record<ArticleTodoKind, string> = {
  declining: "進站較前期下滑", "low-ctr": "有曝光但點擊率偏低", "missing-meta": "缺封面或搜尋描述",
  stale: "超過 180 天未更新", "no-sessions": "期間內沒有進站",
};
export type AllArticlesSortKey = "sessions" | "sessionsDelta" | "engagementRate" | "impressions" | "clicks" | "position" | "updatedAt";
export type AllArticleInput = {
  id: string; type: "ARTICLE" | "CASE"; slug: string; title: string; formerSlugs: string[];
  coverImage: string | null; caseCoverImage: string | null; seoDescription: string | null;
  publishedAt: Date | null; updatedAt: Date; categories: Array<{ id: string; name: string; slug: string }>;
};
export type AllArticleMetrics = {
  sessions: number | null; previousSessions: number | null; sessionsDelta: number | null;
  sessionsChangeRate: number | null; engagementRate: number | null; averageSeconds: number | null;
  keyEvents: number | null; averageSessions: number | null;
  impressions: number | null; clicks: number | null; ctr: number | null; position: number | null;
};
export type AllArticleRow = AllArticleInput & AllArticleMetrics & {
  missingCover: boolean; missingSeoDescription: boolean; stale: boolean; issues: ArticleTodoKind[];
};
export type AllArticlesGroup = AllArticleMetrics & { key: string; label: string; count: number };
export type AllArticlesSummary = AllArticleMetrics & { totalArticles: number };
export type AllArticlesTodoCounts = Record<ArticleTodoKind, number | null>;
export type AllArticlesAnalysis = {
  rows: AllArticleRow[]; summary: AllArticlesSummary; byType: AllArticlesGroup[]; byCategory: AllArticlesGroup[];
  todoCounts: AllArticlesTodoCounts; ga4Available: boolean; searchAvailable: boolean;
};
export type AllArticlesFilters = {
  q?: string; type?: "ARTICLE" | "CASE"; category?: string; issue?: ArticleTodoKind;
  sort?: AllArticlesSortKey; ascending?: boolean;
};
export type AllArticlesCsv = { header: string[]; rows: Array<Array<string | number>> };

const emptyGa4 = { sessions: null, previousSessions: null, sessionsDelta: null, sessionsChangeRate: null,
  engagementRate: null, averageSeconds: null, keyEvents: null, averageSessions: null };
const emptySearch = { impressions: null, clicks: null, ctr: null, position: null };

/** 對應搜尋網址時，與搜尋報表使用相同的解碼與正規化規則。 */
function normalizeUrl(value: string): string {
  try { return decodeURIComponent(value).normalize("NFC").replace(/\/$/, ""); }
  catch (error) { if (!(error instanceof URIError)) throw error; return value.replace(/\/$/, ""); }
}

export function analyzeAllArticles(input: {
  articles: AllArticleInput[]; sessions: { rows: SessionRow[]; period: ReportPeriod } | null;
  search: SearchPageRow[] | null; rules: AdviceRules; siteUrl: string; now: Date;
}): AllArticlesAnalysis {
  const { articles, sessions, search, rules, siteUrl, now } = input;
  const byArticle = sessions ? Map.groupBy(sessions.rows, createArticleLookup(articles)) : new Map<string | undefined, SessionRow[]>();
  const searchLookup = search && createSearchLookup(search);
  const slugOwners = new Map([
    ...articles.flatMap((article) => article.formerSlugs.map((slug) => [slug.normalize("NFC"), article.id] as const)),
    ...articles.map((article) => [article.slug.normalize("NFC"), article.id] as const),
  ]);
  const currentRows = (id: string) => (byArticle.get(id) ?? []).filter((row) => sessions && isCurrent(row, sessions.period));
  const rows: AllArticleRow[] = articles.map((article) => {
    const matched = byArticle.get(article.id) ?? [];
    const current = sessions ? summarize(currentRows(article.id)) : null;
    const previous = sessions ? summarize(matched.filter((row) => !isCurrent(row, sessions.period))).sessions : null;
    const ga4 = current && previous !== null ? {
      ...current, previousSessions: previous, sessionsDelta: current.sessions - previous,
      sessionsChangeRate: previous > 0 ? (current.sessions - previous) / previous : null,
      averageSessions: current.sessions,
    } : emptyGa4;
    const urls = new Set([article.slug, ...article.formerSlugs]
      .filter((slug) => slugOwners.get(slug.normalize("NFC")) === article.id)
      .map((slug) => normalizeUrl(`${siteUrl.replace(/\/$/, "")}${contentPath(slug, article.type)}`)));
    const found = searchLookup ? [...urls].flatMap((url) => { const row = searchLookup(url); return row ? [row] : []; }) : [];
    const impressions = found.reduce((sum, row) => sum + row.impressions, 0);
    const clicks = found.reduce((sum, row) => sum + row.clicks, 0);
    const searchMetrics = search ? { impressions, clicks, ctr: impressions ? clicks / impressions : null,
      position: impressions ? found.reduce((sum, row) => sum + row.position * row.impressions, 0) / impressions : null } : emptySearch;
    return { ...article, ...ga4, ...searchMetrics,
      missingCover: article.type === "CASE" ? !article.caseCoverImage && !article.coverImage : !article.coverImage,
      missingSeoDescription: !article.seoDescription?.trim(),
      stale: now.getTime() - article.updatedAt.getTime() > STALE_ARTICLE_DAYS * 86_400_000,
      issues: [],
    };
  });
  const aggregate = (items: AllArticleRow[]): AllArticleMetrics => {
    const current = sessions ? summarize(items.flatMap((item) => currentRows(item.id))) : null;
    const previous = sessions ? items.reduce((sum, item) => sum + (item.previousSessions ?? 0), 0) : null;
    const ga4 = current && previous !== null ? { ...current, previousSessions: previous,
      sessionsDelta: current.sessions - previous, sessionsChangeRate: previous > 0 ? (current.sessions - previous) / previous : null,
      averageSessions: items.length ? current.sessions / items.length : null } : emptyGa4;
    const impressions = items.reduce((sum, item) => sum + (item.impressions ?? 0), 0);
    const clicks = items.reduce((sum, item) => sum + (item.clicks ?? 0), 0);
    return { ...ga4, ...(search ? { impressions, clicks, ctr: impressions ? clicks / impressions : null,
      position: impressions ? items.reduce((sum, item) => sum + (item.position ?? 0) * (item.impressions ?? 0), 0) / impressions : null } : emptySearch) };
  };
  const summary = { totalArticles: articles.length, ...aggregate(rows) };
  const averageImpressions = articles.length ? (summary.impressions ?? 0) / articles.length : 0;
  const siteCtr = summary.impressions ? (summary.clicks ?? 0) / summary.impressions : 0;
  for (const row of rows) {
    if (row.previousSessions !== null && row.sessions !== null && row.previousSessions >= DECLINING_MIN_PREVIOUS_SESSIONS &&
      row.sessions < row.previousSessions && Math.round((row.previousSessions - row.sessions) / row.previousSessions * 1e6) / 1e6 >= DECLINING_DROP_RATIO) row.issues.push("declining");
    if (row.impressions !== null && row.impressions > averageImpressions && siteCtr > 0 &&
      Math.round(((row.ctr ?? 0) / siteCtr) * 1e6) / 1e4 < rules.clickRateRatio) row.issues.push("low-ctr");
    if (row.missingCover || row.missingSeoDescription) row.issues.push("missing-meta");
    if (row.stale) row.issues.push("stale");
    if (row.sessions === 0) row.issues.push("no-sessions");
  }
  const countIssue = (kind: ArticleTodoKind) => rows.filter((row) => row.issues.includes(kind)).length;
  const todoCounts: AllArticlesTodoCounts = { declining: sessions ? countIssue("declining") : null,
    "low-ctr": search ? countIssue("low-ctr") : null, "missing-meta": countIssue("missing-meta"),
    stale: countIssue("stale"), "no-sessions": sessions ? countIssue("no-sessions") : null };
  const group = (key: string, label: string, items: AllArticleRow[]): AllArticlesGroup => ({ key, label, count: items.length, ...aggregate(items) });
  const byType = [group("ARTICLE", "文章", rows.filter((row) => row.type === "ARTICLE")),
    group("CASE", "實戰案例", rows.filter((row) => row.type === "CASE"))];
  const categories = new Map<string, { label: string; rows: AllArticleRow[] }>();
  for (const row of rows) {
    const entries = row.categories.length ? row.categories : [{ id: UNCATEGORIZED_KEY, name: "未分類" }];
    for (const category of new Map(entries.map((entry) => [entry.id, entry])).values()) {
      const entry = categories.get(category.id) ?? { label: category.name, rows: [] };
      entry.rows.push(row); categories.set(category.id, entry);
    }
  }
  const byCategory = [...categories].map(([key, value]) => group(key, value.label, value.rows))
    .sort((a, b) => (sessions ? (b.sessions ?? 0) - (a.sessions ?? 0) : 0) || b.count - a.count || a.label.localeCompare(b.label, "zh-Hant"));
  return { rows, summary, byType, byCategory, todoCounts, ga4Available: sessions !== null, searchAvailable: search !== null };
}

export function filterAndSortAllArticles(rows: AllArticleRow[], filters: AllArticlesFilters): AllArticleRow[] {
  const q = filters.q?.trim().toLowerCase();
  const result = rows.filter((row) => (!q || row.title.toLowerCase().includes(q) || row.slug.toLowerCase().includes(q)) &&
    (!filters.type || row.type === filters.type) && (!filters.category || (filters.category === UNCATEGORIZED_KEY
      ? row.categories.length === 0 : row.categories.some((category) => category.id === filters.category || category.slug === filters.category))) &&
    (!filters.issue || row.issues.includes(filters.issue)));
  if (filters.sort) {
    const key = filters.sort;
    result.sort((a, b) => {
      const av = key === "updatedAt" ? a.updatedAt.getTime() : a[key];
      const bv = key === "updatedAt" ? b.updatedAt.getTime() : b[key];
      if (av === null) return bv === null ? 0 : 1;
      if (bv === null) return -1;
      return (av - bv) * (filters.ascending ? 1 : -1);
    });
  }
  return result;
}

export function buildAllArticlesCsv(rows: AllArticleRow[], availability: { ga4Available: boolean; searchAvailable: boolean }): AllArticlesCsv {
  const value = (available: boolean, number: number | null): string | number => !available ? "無法讀取" : number ?? "—";
  return {
    header: ["標題", "類型", "代稱", "分類", "發布日期", "更新日期", "進站次數", "前期進站次數", "進站差異", "進站變化率", "互動率", "平均互動秒數", "重要事件", "平均進站次數", "曝光次數", "點擊次數", "點擊率", "平均排名", "待處理"],
    rows: rows.map((row) => [row.title, row.type === "ARTICLE" ? "文章" : "實戰案例", row.slug,
      row.categories.map((category) => category.name).join("、") || "未分類",
      row.publishedAt ? formatTaipeiDate(row.publishedAt) : "—", formatTaipeiDate(row.updatedAt),
      ...([row.sessions, row.previousSessions, row.sessionsDelta, row.sessionsChangeRate, row.engagementRate, row.averageSeconds, row.keyEvents, row.averageSessions].map((n) => value(availability.ga4Available, n))),
      ...([row.impressions, row.clicks, row.ctr, row.position].map((n) => value(availability.searchAvailable, n))),
      row.issues.map((issue) => ARTICLE_TODO_LABELS[issue]).join("、")]),
  };
}
