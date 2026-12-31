import type { DeviceType } from "../domain";

export type PostSummary = { id: string; slug: string; title: string; deletedAt: Date | null };

export type PostViewEventRecord = {
  id: string;
  postId: string;
  viewedAt: Date;
  ip: string;
  userAgent: string;
  referer: string | null;
  source: string | null;
  acceptLanguage: string | null;
  deviceType: DeviceType;
  fingerprint: string;
};

export type PostAnalyticsAggregate = {
  postId: string;
  slug: string;
  title: string;
  views: number;
  uniqueCount: number;
  previousViews: number;
  previousUniqueCount: number;
  lastViewedAt: Date | null;
};

export type AnalyticsPeriod = {
  since: Date;
  until: Date;
  previousSince: Date;
  previousUntil: Date;
  categoryId?: string;
  tagId?: string;
  publishedFrom?: Date;
  publishedTo?: Date;
};

export type ListPostViewEventsFilter = {
  postId: string;
  since?: Date;
  until?: Date;
  deviceType?: DeviceType;
  /** null 為沒有記錄來源的舊事件；undefined 為不限來源。 */
  source?: string | null;
  ip?: { mode: "contains" | "equals"; value: string };
  userAgentContains?: string;
  refererContains?: string;
};

export type PostViewSummary = {
  views: number;
  visitors: number;
  sources: Array<{ source: string | null; count: number }>;
  devices: Array<{ deviceType: DeviceType; count: number }>;
  /** 只含有瀏覽的台北日期。 */
  days: Array<{ date: string; count: number }>;
};

export interface AnalyticsRepository {
  getPostSummary(postId: string): Promise<PostSummary | null>;
  listPostAnalyticsSummaries(params: AnalyticsPeriod): Promise<PostAnalyticsAggregate[]>;
  listSourceCounts(params: { since: Date; until: Date; postIds: string[] }): Promise<Array<{ postId: string; source: string | null; count: number }>>;
  findRecentViewEvent(params: { postId: string; fingerprint: string; since: Date }): Promise<{ id: string } | null>;
  createViewEvent(data: {
    postId: string;
    slug: string;
    ip: string;
    userAgent: string;
    referer?: string | null;
    source?: string | null;
    acceptLanguage?: string | null;
    deviceType: DeviceType;
    fingerprint: string;
  }): Promise<{ id: string }>;
  listPostViewEvents(params: {
    filter: ListPostViewEventsFilter;
    page: number;
    pageSize: number;
  }): Promise<{ total: number; events: PostViewEventRecord[] }>;
  summarizePostViewEvents(filter: ListPostViewEventsFilter): Promise<PostViewSummary>;
}
