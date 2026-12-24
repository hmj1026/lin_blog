import { loadPage } from "@/lib/pagination-utils";
import { NEWSLETTER_CONSENT_NOTICE_VERSION, normalizeNewsletterSubscriptionStatus } from "../domain";
import type { NewsletterSubscriptionListItem, NewsletterSubscriptionListPage, NewsletterSubscriptionListRepository, NewsletterSubscriptionStatusCounts } from "./ports";

/** 後台訂閱名單查詢所需的最小 application ports。 */
type NewsletterSubscriptionQueryDependencies = { listRepo?: NewsletterSubscriptionListRepository; now: () => Date };

/** 後台名單預設每頁筆數。 */
export const DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE = 20;
/** 後台名單每頁筆數上限。 */
export const MAX_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE = 50;

/** 將不可信每頁筆數限制在 application 支援範圍。 */
function clampPageSize(pageSize: number | undefined): number {
  if (!Number.isFinite(pageSize)) return DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE;
  return Math.min(MAX_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE, Math.max(1, Math.trunc(pageSize as number)));
}

/** 將 repository record 白名單映射為後台安全 DTO。 */
function toSafeListItem(record: NewsletterSubscriptionListItem): NewsletterSubscriptionListItem {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    status: record.status,
    consentNoticeVersion: record.consentNoticeVersion,
    placement: record.placement ?? null,
    createdAt: record.createdAt,
    requestedAt: record.requestedAt,
    confirmedAt: record.confirmedAt,
    lastUnsubscribedAt: record.lastUnsubscribedAt,
  };
}

/** 建立後台訂閱名單查詢 actions。 */
export function createNewsletterSubscriptionQueryActions(deps: NewsletterSubscriptionQueryDependencies) {
  return {
    /** 後台有界名單與 URL status query。 */
    async listSubscriptions(params: { search?: string; status?: string; page?: number; pageSize?: number }): Promise<NewsletterSubscriptionListPage> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      const pageSize = clampPageSize(params.pageSize);
      const status = normalizeNewsletterSubscriptionStatus(params.status);
      const search = params.search?.trim() || undefined;
      const { listRepo } = deps;
      const result = await loadPage({ page: params.page, pageSize }, (page) =>
        listRepo.list({ search, status, page, pageSize })
      );
      return { ...result, items: result.items.map(toSafeListItem), status };
    },

    /** 取得所有生命週期狀態的總數。 */
    async countSubscriptionsByStatus(): Promise<NewsletterSubscriptionStatusCounts> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      return deps.listRepo.countByStatus();
    },

    /** 取得近 7／30 日成長，只計入目前同意版本仍有效的確認。 */
    async countSubscriberGrowth(): Promise<{ last7Days: number; last30Days: number }> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      const now = deps.now().getTime();
      return deps.listRepo.countGrowth({
        since7Days: new Date(now - 7 * 86_400_000),
        since30Days: new Date(now - 30 * 86_400_000),
        currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
      });
    },
  };
}
