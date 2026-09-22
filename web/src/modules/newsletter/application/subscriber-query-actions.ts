import { computeTotalPages, resolveOverflowPage } from "@/lib/pagination-utils";
import { NEWSLETTER_CONSENT_NOTICE_VERSION, normalizeSubscriberStatus } from "../domain";
import type { SubscriberListItem, SubscriberListPage, SubscriberListRepository, SubscriberStatusCounts } from "./ports";

/** 後台訂閱名單查詢所需的最小 application ports。 */
type SubscriberQueryDependencies = { listRepo?: SubscriberListRepository; now: () => Date };

/** 後台名單預設每頁筆數。 */
export const DEFAULT_SUBSCRIBER_PAGE_SIZE = 20;
/** 後台名單每頁筆數上限。 */
export const MAX_SUBSCRIBER_PAGE_SIZE = 50;
/** 後台名單頁碼安全上限。 */
export const MAX_SUBSCRIBER_PAGE = 10_000;

/** 將不可信頁碼限制在 application 支援範圍。 */
function clampPage(page: number | undefined): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(MAX_SUBSCRIBER_PAGE, Math.max(1, Math.trunc(page as number)));
}

/** 將不可信每頁筆數限制在 application 支援範圍。 */
function clampPageSize(pageSize: number | undefined): number {
  if (!Number.isFinite(pageSize)) return DEFAULT_SUBSCRIBER_PAGE_SIZE;
  return Math.min(MAX_SUBSCRIBER_PAGE_SIZE, Math.max(1, Math.trunc(pageSize as number)));
}

/** 將 repository record 白名單映射為後台安全 DTO。 */
function toSafeListItem(record: SubscriberListItem): SubscriberListItem {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    status: record.status,
    consentNoticeVersion: record.consentNoticeVersion,
    createdAt: record.createdAt,
    requestedAt: record.requestedAt,
    confirmedAt: record.confirmedAt,
    lastUnsubscribedAt: record.lastUnsubscribedAt,
  };
}

/** 建立後台訂閱名單查詢 actions。 */
export function createSubscriberQueryActions(deps: SubscriberQueryDependencies) {
  return {
    /** 後台有界名單與 URL status query。 */
    async listSubscribers(params: { search?: string; status?: string; page?: number; pageSize?: number }): Promise<SubscriberListPage> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      const page = clampPage(params.page);
      const pageSize = clampPageSize(params.pageSize);
      const status = normalizeSubscriberStatus(params.status);
      const trimmedSearch = params.search?.trim();
      const listParams = { search: trimmedSearch || undefined, status, page, pageSize };
      let result = await deps.listRepo.list(listParams);
      let effectivePage = page;
      const totalPages = computeTotalPages(result.total, pageSize);
      const overflowPage = resolveOverflowPage({ itemCount: result.items.length, total: result.total, page, totalPages });
      if (overflowPage !== null) {
        effectivePage = overflowPage;
        result = await deps.listRepo.list({ ...listParams, page: effectivePage });
      }
      return { items: result.items.map(toSafeListItem), total: result.total, page: effectivePage, pageSize, status };
    },

    /** 只計算目前有效同意的確認訂閱者在近 7／30 天的成長。 */
    async countSubscriberGrowth(now = deps.now()) {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      return deps.listRepo.countGrowth({
        since7Days: new Date(now.getTime() - 7 * 86_400_000),
        since30Days: new Date(now.getTime() - 30 * 86_400_000),
        currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
      });
    },

    /** 一次取得所有狀態總數與目前有效同意的確認成長彙總。 */
    async countSubscriberSummary(now = deps.now()): Promise<{ counts: SubscriberStatusCounts; growth: { last7Days: number; last30Days: number } }> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      const [counts, growth] = await Promise.all([
        deps.listRepo.countByStatus(),
        deps.listRepo.countGrowth({
          since7Days: new Date(now.getTime() - 7 * 86_400_000),
          since30Days: new Date(now.getTime() - 30 * 86_400_000),
          currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
        }),
      ]);
      return { counts, growth };
    },
  };
}
