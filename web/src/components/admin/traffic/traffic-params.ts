import { ARTICLE_TODO_LABELS, type ArticleTodoKind, type AllArticlesFilters, type AllArticlesSortKey } from "@/modules/traffic-reports/client";
import type { ReportDays } from "@/modules/traffic-reports/client";

const PATH = "/admin/analytics";
export const DAY_OPTIONS: ReportDays[] = [7, 28, 90];
const DEFAULT_DAYS: ReportDays = 28;

export const SORT_LABELS = {
  sessions: "進站次數",
  engagementRate: "互動率",
  averageSeconds: "平均互動時間",
  keyEvents: "讀者行動",
} as const;
export type SortKey = keyof typeof SORT_LABELS;

/** 目前網址上的條件，每個參數只有一個值。 */
export type TrafficParams = Record<string, string>;

export const readDays = (params: TrafficParams): ReportDays => DAY_OPTIONS.find((days) => String(days) === params.days) ?? DEFAULT_DAYS;

export const readSort = (params: TrafficParams): { key: SortKey; ascending: boolean } => ({
  key: Object.hasOwn(SORT_LABELS, params.sort ?? "") ? (params.sort as SortKey) : "sessions",
  ascending: params.order === "asc",
});

/** 保留目前條件並套用變更；undefined 代表移除該條件。 */
export function trafficHref(params: TrafficParams, changes: Record<string, string | undefined>): string {
  const entries = Object.entries({ ...params, ...changes }).filter((entry): entry is [string, string] => Boolean(entry[1]));
  const query = new URLSearchParams(entries).toString();
  return query ? `${PATH}?${query}` : PATH;
}

export type TrafficTab = "overview" | "articles";
export const readTab = (params: TrafficParams): TrafficTab => params.tab === "articles" ? "articles" : "overview";
export const ALL_ARTICLES_SORT_LABELS: Record<AllArticlesSortKey, string> = {
  sessions: "進站次數", sessionsDelta: "較前期變化", engagementRate: "互動率", impressions: "搜尋曝光",
  clicks: "搜尋點擊", position: "平均排名", updatedAt: "最後更新日",
};
export function readAllArticlesFilters(params: TrafficParams): AllArticlesFilters & { sort: AllArticlesSortKey; ascending: boolean } {
  return {
    q: params.q?.trim() || undefined,
    type: params.type === "ARTICLE" || params.type === "CASE" ? params.type : undefined,
    category: params.category?.trim() || undefined,
    issue: Object.hasOwn(ARTICLE_TODO_LABELS, params.issue ?? "") ? params.issue as ArticleTodoKind : undefined,
    sort: Object.hasOwn(ALL_ARTICLES_SORT_LABELS, params.sort ?? "") ? params.sort as AllArticlesSortKey : "sessions",
    ascending: params.order === "asc",
  };
}
export function allArticlesExportHref(params: TrafficParams): string {
  const filters = readAllArticlesFilters(params);
  const query = new URLSearchParams({ days: String(readDays(params)) });
  for (const key of ["q", "type", "category", "issue", "sort"] as const) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  if (filters.ascending) query.set("order", "asc");
  return `/api/admin/analytics/articles/export?${query}`;
}
