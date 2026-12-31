import crypto from "crypto";
import { loadPage } from "@/lib/pagination-utils";
import type { AnalyticsRepository, ListPostViewEventsFilter } from "./ports";
import {
  buildAnalyticsDateRange,
  calculatePercentChange,
  clampInt,
  describeTrafficSource,
  detectDeviceType,
  isBotUserAgent,
  listTaipeiDays,
  resolveTrafficSource,
  stripReferrer,
  OTHER_SOURCES,
  UNRECORDED_SOURCE,
  type DeviceType,
  type Visit,
} from "../domain";

export type AnalyticsUseCases = ReturnType<typeof createAnalyticsUseCases>;

const MAX_PAGE_SIZE = 100;
const RECENT_FINGERPRINT_WINDOW_MS = 30 * 60 * 1000;
/** 來源可由訪客的網址決定，種類沒有上限；清單只列前幾名。 */
const TOP_SOURCES_LIMIT = 10;
const MAX_TREND_DAYS = 90;

export type PostViewEventsQuery = {
  postId: string;
  from?: Date;
  to?: Date;
  deviceType?: DeviceType;
  /** 來源識別碼；`unrecorded` 為沒有記錄來源的舊事件。 */
  source?: string;
  ipMode?: "contains" | "equals";
  ip?: string;
  userAgent?: string;
  referer?: string;
};

export function createAnalyticsUseCases(deps: {
  analytics: AnalyticsRepository;
  now?: () => Date;
  internalHosts?: string[];
}) {
  const now = deps.now ?? (() => new Date());

  return {
    listPostAnalyticsSummary: async (params: { days: number; categoryId?: string; tagId?: string; publishedFrom?: Date; publishedTo?: Date }) => {
      const range = buildAnalyticsDateRange({ days: params.days, now: now() });
      const rows = await deps.analytics.listPostAnalyticsSummaries({
        ...range,
        categoryId: params.categoryId,
        tagId: params.tagId,
        publishedFrom: params.publishedFrom,
        publishedTo: params.publishedTo,
      });
      const sources = rows.length > 0
        ? await deps.analytics.listSourceCounts({ since: range.since, until: range.until, postIds: rows.map((row) => row.postId) })
        : [];
      const sourcesByPost = aggregateTrafficSourcesByPost(sources);

      return rows.map((row) => ({
        ...row,
        percentChange: calculatePercentChange(row.views, row.previousViews),
        sources: sourcesByPost.get(row.postId) ?? [],
      }));
    },

    recordPostView: async (params: {
      post: { id: string; slug: string; deletedAt: Date | null; status: "PUBLISHED" | "DRAFT" | "SCHEDULED" };
      source?: "frontend" | "preview";
      ip: string;
      userAgent: string;
      /** 部署前開啟的頁面不會提供，來源留空。 */
      visit?: Visit;
      acceptLanguage?: string;
    }) => {
      if (params.source === "preview") return { ignored: true as const };
      if (params.post.deletedAt || params.post.status !== "PUBLISHED") return { ignored: true as const };

      const ua = params.userAgent ?? "";
      if (isBotUserAgent(ua)) return { ignored: true as const };

      const fingerprint = crypto.createHash("sha256").update(`${params.ip}|${ua}`).digest("hex");
      const deviceType = detectDeviceType(ua);

      const since = new Date(Date.now() - RECENT_FINGERPRINT_WINDOW_MS);
      const recent = await deps.analytics.findRecentViewEvent({ postId: params.post.id, fingerprint, since });
      if (recent) return { ignored: true as const };

      await deps.analytics.createViewEvent({
        postId: params.post.id,
        slug: params.post.slug,
        ip: params.ip,
        userAgent: ua,
        referer: params.visit ? stripReferrer(params.visit.referrer) : null,
        source: params.visit ? resolveTrafficSource(params.visit, deps.internalHosts) : null,
        acceptLanguage: params.acceptLanguage ?? null,
        deviceType,
        fingerprint,
      });

      return { ok: true as const, deviceType: deviceType satisfies DeviceType };
    },

    getPostSummary: (postId: string) => deps.analytics.getPostSummary(postId),

    /** 與 `listPostViewEvents` 相同條件的摘要；每日趨勢補 0，最多列最後 90 天。 */
    summarizePostViewEvents: async (params: PostViewEventsQuery & { from: Date }) => {
      const summary = await deps.analytics.summarizePostViewEvents(toViewEventsFilter(params));
      const today = now();
      const { days, truncated } = listTaipeiDays(params.from, params.to && params.to < today ? params.to : today, MAX_TREND_DAYS);
      const counts = new Map(summary.days.map(({ date, count }) => [date, count]));
      return {
        views: summary.views,
        visitors: summary.visitors,
        sources: aggregateTrafficSources(summary.sources),
        devices: summary.devices.toSorted((a, b) => b.count - a.count),
        days: days.map((date) => ({ date, count: counts.get(date) ?? 0 })),
        daysTruncated: truncated,
      };
    },

    listPostViewEvents: async (params: PostViewEventsQuery & { page?: number; pageSize?: number }) => {
      const pageSize = clampInt(params.pageSize ?? 50, 1, MAX_PAGE_SIZE);
      const filter = toViewEventsFilter(params);

      return loadPage({ page: params.page, pageSize }, (page) =>
        deps.analytics.listPostViewEvents({ filter, page, pageSize })
      );
    },
  };
}

/** 摘要與明細共用，兩者的條件才會一致。 */
function toViewEventsFilter(params: PostViewEventsQuery): ListPostViewEventsFilter {
  const ip = params.ip?.trim();
  return {
    postId: params.postId,
    since: params.from,
    until: params.to,
    deviceType: params.deviceType,
    source: params.source === UNRECORDED_SOURCE ? null : params.source,
    ip: ip && params.ipMode ? { mode: params.ipMode, value: ip } : undefined,
    userAgentContains: params.userAgent?.trim() || undefined,
    refererContains: params.referer?.trim() || undefined,
  };
}

/** 加上顯示名稱並由高至低排序，超過上限的併為「其他」，總數不變。 */
function aggregateTrafficSources(rows: Array<{ source: string | null; count: number }>) {
  const sorted = rows
    .map(({ source, count }) => ({ source: source ?? UNRECORDED_SOURCE, name: describeTrafficSource(source), count }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
  const rest = sorted.slice(TOP_SOURCES_LIMIT).reduce((sum, { count }) => sum + count, 0);
  const top = sorted.slice(0, TOP_SOURCES_LIMIT);
  return rest > 0 ? [...top, { source: OTHER_SOURCES, name: "其他", count: rest }] : top;
}

/** 將每篇文章的來源計數分組。 */
function aggregateTrafficSourcesByPost(rows: Array<{ postId: string; source: string | null; count: number }>) {
  const grouped = Map.groupBy(rows, (row) => row.postId);
  return new Map(Array.from(grouped, ([postId, counts]) => [postId, aggregateTrafficSources(counts)]));
}
