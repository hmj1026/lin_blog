import "server-only";

import { cache as reactCache } from "react";
import { industriesUseCases, postDraftUseCases, postsUseCases } from "@/modules/posts";
import { sitePagesUseCases } from "@/modules/site-pages";
import { listToolNames, toolDraftUseCases, toolsUseCases } from "@/modules/tools";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { isReadablePost } from "@/modules/posts/domain";
import { analyticsUseCases } from "@/modules/analytics";
import { adviceRules, trafficReportUseCases } from "@/modules/traffic-reports";
import { mediaUseCases } from "@/modules/media";
import { securityAdminUseCases } from "@/modules/security-admin";
import { discoveryUseCases } from "@/modules/discovery";
import type { PublicPostSummary } from "@/modules/discovery";
import {
  getNewsletterAcquisitionState,
  getNewsletterManagementState,
  newsletterAdministration,
  newsletterBackfillBatch,
  newsletterBackfillPreview,
  newsletterDeliveryUseCases,
  newsletterRecovery,
  newsletterUseCases,
} from "@/modules/newsletter";
import { auditUseCases, type AuditQuery } from "@/modules/audit";
import { inquiryHandling, inquiryNotification, inquirySettings, inquirySubmission, inquiryTypes } from "@/modules/inquiries";
import { logger } from "@/lib/logger";
import { throwIfDiscoveryFaultInjected } from "@/lib/server/discovery-fault-injection";

export const toolsQueries = {
  listAdmin: toolsUseCases.listAdmin,
  getAdmin: reactCache(toolsUseCases.getAdmin),
  draft: reactCache(toolDraftUseCases.get),
  publicRevision: reactCache(toolDraftUseCases.publicRevision),
};

const NO_PARAMS_KEY = "__no-params__";

type CacheFn = <Args extends unknown[], Result>(fn: (...args: Args) => Result) => (...args: Args) => Result;

const fallbackCache: CacheFn = (fn) => fn;
const cacheFn: CacheFn = typeof reactCache === "function"
  ? (reactCache as CacheFn)
  : fallbackCache;

/**
 * Normalize params with stable ordering to keep cache keys consistent.
 */
function normalizeForKey(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeForKey);
  }

  if (value && typeof value === "object" && value.constructor === Object) {
    const result: Record<string, unknown> = {};
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) {
      result[key] = normalizeForKey(record[key]);
    }
    return result;
  }

  return value;
}

/**
 * Serialize params into a stable cache key.
 */
function toCacheKey(value?: unknown): string {
  if (value === undefined) return NO_PARAMS_KEY;
  return JSON.stringify(normalizeForKey(value));
}

/**
 * Restore params from a cache key.
 */
function fromCacheKey<T>(key: string): T | undefined {
  if (key === NO_PARAMS_KEY) return undefined;
  return JSON.parse(key) as T;
}

/**
 * Wrap optional object params with per-request dedupe cache.
 */
function cacheByOptionalObject<P, R>(fn: (params?: P) => Promise<R>) {
  const cached = cacheFn((key: string) => fn(fromCacheKey<P>(key)));
  return (params?: P) => cached(toCacheKey(params));
}

/**
 * Wrap object params with per-request dedupe cache.
 */
function cacheByObject<P, R>(fn: (params: P) => Promise<R>) {
  const cached = cacheFn((key: string) => fn(fromCacheKey<P>(key) as P));
  return (params: P) => cached(toCacheKey(params));
}

const listPublishedPosts = cacheByOptionalObject(postsUseCases.listPublishedPosts);
const listSameCategoryPosts = cacheByObject(postsUseCases.listSameCategoryPosts);
const listPublishedPostsByIds = cacheByObject(postsUseCases.listPublishedPostsByIds);
const listPublishedPostsPaginated = cacheByObject(postsUseCases.listPublishedPostsPaginated);
const listAdminPosts = cacheByObject((params: Parameters<typeof postsUseCases.listAdminPosts>[0]) => postsUseCases.listAdminPosts(params));
const countPublishedUncategorized = cacheFn(() => postsUseCases.countPublishedUncategorized());
const listPublishedForSitemap = cacheFn(() => postsUseCases.listPublishedForSitemap());
const listPublishedWithFormerSlugs = cacheFn(() => postsUseCases.listPublishedWithFormerSlugs());
const listPublishedForAnalysis = cacheFn(() => postsUseCases.listPublishedForAnalysis());
const listPublicIndustries = cacheFn(() => postsUseCases.listPublicIndustries());
const getPostBySlug = cacheFn((slug: string) => postsUseCases.getPostBySlug(slug));
const getPostById = cacheFn((id: string) => postsUseCases.getPostById(id));

/**
 * Reuse cached post reads and apply readable checks.
 */
const getReadablePostBySlug = cacheFn(async (key: string) => {
  const input = fromCacheKey<{ slug: string; allowDraft: boolean }>(key);
  if (!input) return null;

  const post = await getPostBySlug(input.slug);
  if (!post) return null;
  if (!isReadablePost({ status: post.status, deletedAt: post.deletedAt, publishedAt: post.publishedAt }, { allowDraft: input.allowDraft })) return null;
  return post;
});

/**
 * Build stable key for related post queries (only needed fields).
 */
function toRelatedKey(input: { post: { slug: string; categories: { id: string }[]; tags: { id: string }[] } }) {
  const categoryIds = input.post.categories.map((category) => category.id).sort();
  const tagIds = input.post.tags.map((tag) => tag.id).sort();

  return toCacheKey({
    slug: input.post.slug,
    categoryIds,
    tagIds,
  });
}

const listRelatedPublishedPosts = cacheFn(async (key: string) => {
  const params = fromCacheKey<{ slug: string; categoryIds: string[]; tagIds: string[] }>(key);
  if (!params) return [];

  return postsUseCases.listRelatedPublishedPosts({
    post: {
      slug: params.slug,
      categories: params.categoryIds.map((id) => ({ id })),
      tags: params.tagIds.map((id) => ({ id })),
    },
  });
});

const listActiveCategories = cacheByOptionalObject(postsUseCases.listActiveCategories);
const listAllCategories = cacheFn(() => postsUseCases.listAllCategories());
const getCategoryBySlug = cacheFn((slug: string) => postsUseCases.getCategoryBySlug(slug));
const listActiveTags = cacheByOptionalObject(postsUseCases.listActiveTags);
const listAllTags = cacheFn(() => postsUseCases.listAllTags());
const findTagsBySlugOrName = cacheFn((value: string) => postsUseCases.findTagsBySlugOrName(value));
const listPostVersions = cacheFn((postId: string) => postsUseCases.listPostVersions(postId));
const getPostVersion = cacheFn((postId: string, versionId: string) => postsUseCases.getPostVersion(postId, versionId));
const exportPosts = cacheByObject((params: { ids?: string[] }) => postsUseCases.exportPosts(params));

/**
 * Posts read queries (per-request dedupe).
 */
export const postsQueries = {
  listPublishedPostsByIds,
  listFeaturedPostChoices: cacheByObject(postsUseCases.listFeaturedPostChoices),
  listPublishedPosts,
  listPublishedPostsPaginated,
  listAdminPosts,
  countPublishedUncategorized,
  listPublishedForSitemap,
  listPublishedWithFormerSlugs,
  listPublishedForAnalysis,
  listPublicIndustries,
  getPostBySlug,
  getPostById,
  getReadablePostBySlug: (input: { slug: string; allowDraft: boolean }) => getReadablePostBySlug(toCacheKey(input)),
  /** 含未發布的變更；只能在 `canPreviewDraft()` 為真時呼叫。 */
  getPreviewPost: cacheFn((slug: string) => postDraftUseCases.preview(slug)),
  listSameCategoryPosts: ({ post, take }: Parameters<typeof postsUseCases.listSameCategoryPosts>[0]) => {
    const categories = post.categories.map(c => c.id).sort().map(id => ({ id }));
    return listSameCategoryPosts({ post: { slug: post.slug, categories }, take });
  },
  listRelatedPublishedPosts: (input: { post: { slug: string; categories: { id: string }[]; tags: { id: string }[] } }) =>
    listRelatedPublishedPosts(toRelatedKey(input)),
  listActiveCategories,
  listAllCategories,
  getCategoryBySlug,
  listActiveTags,
  listAllTags,
  findTagsBySlugOrName,
  listPostVersions,
  getPostVersion,
  exportPosts,
};

/** 產業清單只供後台，公開頁用 `postsQueries.listPublicIndustries`。 */
export const industryQueries = {
  list: cacheFn(() => industriesUseCases.list()),
};

/** 含未上架的工具，只供後台；公開頁用 `@/lib/server/tools-page`。 */
export const adminToolQueries = {
  listNames: cacheFn((canReadUnpublished: boolean) => listToolNames(canReadUnpublished)),
};

export const sitePagesQueries = {
  getCollaboration: cacheFn(() => sitePagesUseCases.getCollaboration()),
  /** 含下架的服務與未公開的內容；公開頁先確認 `published`，再經 `getServicesPageView`。 */
  getServices: cacheFn(() => sitePagesUseCases.getServices()),
  /** 可在合作聯絡表單詢問的服務；頁面未公開時為空。 */
  listOpenServices: cacheFn(() => sitePagesUseCases.listOpenServices()),
};

const getDefault = cacheFn(() => siteSettingsUseCases.getDefault());
const getOrCreateDefault = cacheFn(() => siteSettingsUseCases.getOrCreateDefault());
const getNewsletterSettings = cacheFn(() => siteSettingsUseCases.getNewsletterSettings());

/**
 * Site settings read queries (per-request dedupe).
 */
export const siteSettingsQueries = {
  getDefault,
  getOrCreateDefault,
  getNewsletterSettings,
};

/**
 * Site appearance read queries (per-request dedupe)。公開頁請改用 `getActiveLayout`，它會套用版型預覽。
 */
export const siteAppearanceQueries = {
  getLayout: cacheFn(() => siteAppearanceUseCases.getLayout()),
  getHomepage: cacheFn(() => siteAppearanceUseCases.getHomepage()),
  getLayoutContent: cacheFn(() => siteAppearanceUseCases.getLayoutContent()),
};

/** 文章的未發布變更：只供後台使用，公開頁不可讀取。 */
export const postDraftQueries = {
  get: cacheFn((postId: string) => postDraftUseCases.get(postId)),
};

/** 頁面草稿：只供後台使用，公開頁不可讀取。 */
export const pageDraftQueries = {
  get: cacheFn(pageDraftUseCases.get),
  publicRevision: cacheFn(pageDraftUseCases.publicRevision),
};

// --- Analytics read queries (per-request dedupe) ---
const getPostSummary = cacheFn((postId: string) => analyticsUseCases.getPostSummary(postId));
type PostAnalyticsSummaryParams = { days: number; categoryId?: string; tagId?: string; publishedFrom?: Date; publishedTo?: Date };
const listPostAnalyticsSummaryCached = cacheFn((key: string) => {
  const params = fromCacheKey<PostAnalyticsSummaryParams>(key)!;
  return analyticsUseCases.listPostAnalyticsSummary({
    ...params,
    publishedFrom: params.publishedFrom ? new Date(params.publishedFrom) : undefined,
    publishedTo: params.publishedTo ? new Date(params.publishedTo) : undefined,
  });
});
const listPostAnalyticsSummary = (params: PostAnalyticsSummaryParams) => listPostAnalyticsSummaryCached(toCacheKey(params));

type ListPostViewEventsParams = Parameters<typeof analyticsUseCases.listPostViewEvents>[0];
type SummarizePostViewEventsParams = Parameters<typeof analyticsUseCases.summarizePostViewEvents>[0];

/**
 * 瀏覽明細的 from/to 是 Date 物件；cache key 以 JSON 序列化會轉成字串，
 * 因此在還原時必須把 from/to 重新轉回 Date，維持與底層 use case 相同的型別語意。
 */
const summarizePostViewEventsCached = cacheFn((key: string) => {
  const p = fromCacheKey<SummarizePostViewEventsParams>(key)!;
  return analyticsUseCases.summarizePostViewEvents({ ...p, from: new Date(p.from), to: p.to ? new Date(p.to) : undefined });
});
const listPostViewEventsCached = cacheFn((key: string) => {
  const p = fromCacheKey<ListPostViewEventsParams>(key)!;
  return analyticsUseCases.listPostViewEvents({
    ...p,
    from: p.from ? new Date(p.from) : undefined,
    to: p.to ? new Date(p.to) : undefined,
  });
});

/**
 * Analytics read queries (per-request dedupe).
 */
export const analyticsQueries = {
  getPostSummary,
  listPostAnalyticsSummary,
  listPostViewEvents: (params: ListPostViewEventsParams) => listPostViewEventsCached(toCacheKey(params)),
  summarizePostViewEvents: (params: SummarizePostViewEventsParams) => summarizePostViewEventsCached(toCacheKey(params)),
};

// --- Media read queries (per-request dedupe) ---
const listUploads = cacheByObject((params: { search?: string; type?: string; take?: number }) => mediaUseCases.listUploads(params));
const listUploadsPage = cacheByObject((params: { search?: string; type?: string; deleted?: boolean; missingAlt?: boolean; page?: number; pageSize?: number }) => mediaUseCases.listUploadsPage(params));
const getUploadById = cacheFn((id: string) => mediaUseCases.getUploadById(id));

/**
 * Media read queries (per-request dedupe).
 */
export const mediaQueries = {
  listUploads,
  listUploadsPage,
  getUploadById,
};

// --- Security-admin read queries (per-request dedupe) ---
const listUsers = cacheByOptionalObject((params?: { includeDeleted?: boolean }) => securityAdminUseCases.listUsers(params));
const listActiveRoles = cacheFn(() => securityAdminUseCases.listActiveRoles());
const listDeletedRoles = cacheFn(() => securityAdminUseCases.listDeletedRoles());
const listRolesAndPermissions = cacheFn(() => securityAdminUseCases.listRolesAndPermissions());

/**
 * Security-admin read queries (per-request dedupe).
 */
export const securityAdminQueries = {
  listUsers,
  listActiveRoles,
  listDeletedRoles,
  listRolesAndPermissions,
};

// --- Discovery read queries (per-request dedupe, error-isolated) ---

/**
 * 公開搜尋結果；`kind: "error"` 是探索專用的泛化錯誤狀態（design.md D5：
 * 探索查詢失敗不得讓文章頁失敗），不攜帶內部錯誤細節。
 */
export type DiscoverySearchResult =
  | { kind: "empty-query"; query: string }
  | { kind: "results"; query: string; page: number; pageSize: number; total: number; items: readonly PublicPostSummary[] }
  | { kind: "error"; query: string };

/**
 * 熱門／最新文章列表的泛化結果；`ok: false` 時 `items` 一律為空陣列，
 * 呼叫端只需依 `ok` 決定要顯示清單還是泛化錯誤狀態，不需解讀底層錯誤。
 */
export type DiscoveryListResult = { ok: true; items: readonly PublicPostSummary[] } | { ok: false; items: readonly [] };

/**
 * 公開站內搜尋（error-isolated）。use case 拋出例外時回傳 `kind: "error"`，
 * 不重新拋出，避免探索模組的暫時性錯誤讓文章詳情頁整體失敗。
 */
const searchPublicPosts = cacheByObject(
  async (params: Parameters<typeof discoveryUseCases.searchPublicPosts>[0]): Promise<DiscoverySearchResult> => {
    try {
      return await discoveryUseCases.searchPublicPosts(params);
    } catch {
      logger.error("discovery.search_failed", { code: "QUERY_FAILED" });
      return { kind: "error", query: params.query };
    }
  }
);

/**
 * 公開熱門文章排行（error-isolated）。失敗時回傳 `{ ok: false, items: [] }`。
 */
const listPopularPosts = cacheFn(async (): Promise<DiscoveryListResult> => {
  try {
    await throwIfDiscoveryFaultInjected();
    const items = await discoveryUseCases.listPopularPosts();
    return { ok: true, items };
  } catch {
    logger.error("discovery.popular_posts_failed", { code: "QUERY_FAILED" });
    return { ok: false, items: [] };
  }
});

/**
 * 公開最新文章列表（error-isolated）。失敗時回傳 `{ ok: false, items: [] }`。
 */
const listLatestPosts = cacheFn(async (): Promise<DiscoveryListResult> => {
  try {
    await throwIfDiscoveryFaultInjected();
    const items = await discoveryUseCases.listLatestPosts();
    return { ok: true, items };
  } catch {
    logger.error("discovery.latest_posts_failed", { code: "QUERY_FAILED" });
    return { ok: false, items: [] };
  }
});

/**
 * Discovery 公開讀取查詢（per-request dedupe）。每個查詢皆與 use case 的
 * 例外隔離，探索資料暫時不可用時只影響對應模組，文章主內容不受影響。
 */
export const discoveryQueries = {
  searchPublicPosts,
  listPopularPosts,
  listLatestPosts,
};

// --- Newsletter read queries (per-request dedupe) ---
const getAcquisitionState = cacheFn(async () => getNewsletterAcquisitionState(await getNewsletterSettings()));
const getManagementState = cacheFn(async () => getNewsletterManagementState(await getNewsletterSettings()));
const listSubscriptions = cacheByObject(
  (params: { search?: string; status?: string; page?: number; pageSize?: number }) =>
    newsletterUseCases.listSubscriptions(params)
);
const countSubscriptionsByStatus = cacheFn(() => newsletterUseCases.countSubscriptionsByStatus());
const countSubscriberGrowth = cacheFn(() => newsletterUseCases.countSubscriberGrowth());
const getAdministrationStatus = cacheFn(() => newsletterAdministration.getStatus());
const getDeliveryStatus = cacheFn(() => newsletterDeliveryUseCases.getStatus());
const listRecoveryItems = cacheFn(() => newsletterRecovery.list());
const getBackfillPreview = cacheFn((id: string) => newsletterBackfillPreview.get(id));
const getBackfillBatch = cacheFn((id: string) => newsletterBackfillBatch.get(id));
const listBackfillBatches = cacheFn(() => newsletterBackfillBatch.list());

/**
 * Newsletter read queries (per-request dedupe)。
 *
 * `getAcquisitionState`／`getManagementState` 供公開頁使用，不含訂閱關係資料；
 * 其餘為後台唯讀查詢，只回傳安全 DTO，呼叫端須先檢查 `subscribers:view` 權限。
 */
export const newsletterQueries = {
  getAcquisitionState,
  getManagementState,
  listSubscriptions,
  countSubscriptionsByStatus,
  countSubscriberGrowth,
  getAdministrationStatus,
  getDeliveryStatus,
  listRecoveryItems,
  getBackfillPreview,
  getBackfillBatch,
  listBackfillBatches,
};

// --- Inquiry read queries (per-request dedupe) ---
/**
 * 合作聯絡讀取。`getFormAvailability` 供公開頁使用，不含聯絡資料與通知信箱；
 * 其餘為後台查詢，呼叫端須先檢查 `inquiries:manage`（類型與設定為 `settings:manage`）。
 */
export const inquiryQueries = {
  getFormAvailability: cacheFn(() => inquirySubmission.availability()),
  list: cacheByObject((params: Parameters<typeof inquiryHandling.list>[0]) => inquiryHandling.list(params)),
  detail: cacheFn((id: string) => inquiryHandling.detail(id)),
  unreadSummary: cacheFn(() => inquiryHandling.unreadSummary()),
  unreadCount: cacheFn(() => inquiryHandling.unreadCount()),
  lastPurgedAt: cacheFn(() => inquiryHandling.lastPurgedAt()),
  listTypes: cacheFn(() => inquiryTypes.list()),
  getSettings: cacheFn(() => inquirySettings.get()),
  notificationStatus: cacheFn(() => inquiryNotification.status()),
};

/** 流量報表讀取（模組內快取約 1 小時），呼叫端須先檢查 `analytics:view` 權限。 */
export const trafficReportQueries = {
  getSessions: trafficReportUseCases.getSessions,
  getSearchPages: trafficReportUseCases.getSearchPages,
  getSearchQueries: trafficReportUseCases.getSearchQueries,
  getAdviceRules: cacheFn(() => adviceRules.get()),
};

// --- Audit read queries (per-request dedupe) ---
type AuditListParams = Parameters<typeof auditUseCases.listAuditEvents>[0];
// cache key 以 JSON 序列化，Date 會退化為字串，故取回時重建為 Date（與 listPostAnalyticsSummary 同一模式）。
function auditParams<T extends AuditQuery>(key: string): T {
  const params = fromCacheKey<T>(key)!;
  return {
    ...params,
    since: params.since ? new Date(params.since) : undefined,
    until: params.until ? new Date(params.until) : undefined,
  };
}
const listAuditEventsCached = cacheFn((key: string) => auditUseCases.listAuditEvents(auditParams<AuditListParams>(key)));
const countAuditEventsCached = cacheFn((key: string) => auditUseCases.countAuditEvents(auditParams<AuditQuery>(key)));
const listActorSummaryCached = cacheFn((key: string) => auditUseCases.listActorSummary(auditParams<AuditQuery>(key)));
const listAuditEvents = (params: AuditListParams) => listAuditEventsCached(toCacheKey(params));

/**
 * Audit read queries (per-request dedupe)。後台活動紀錄，受 `audit:view` 權限保護。
 */
export const auditQueries = {
  listAuditEvents,
  countAuditEvents: (params: AuditQuery) => countAuditEventsCached(toCacheKey(params)),
  listActorSummary: (period: Pick<AuditQuery, "since" | "until">) => listActorSummaryCached(toCacheKey(period)),
};
