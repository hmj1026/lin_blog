/**
 * Newsletter 模組的 client-safe 公開介面：僅限純 domain 驗證邏輯與共用常數。
 *
 * 「use client」元件需要與伺服器共用同一份驗證規則（SSOT）時，
 * 一律從本 barrel 匯入；本檔案 MUST NOT 匯入 server-only、Prisma
 * 或模組組合根（index.ts）。伺服器端請改用 `@/modules/newsletter`。
 */
export {
  validateNewsletterSubscriptionInput,
  validateOptionalNewsletterSubscriptionName,
  normalizeNewsletterSubscriptionEmail,
  normalizeNewsletterSubscriptionStatus,
  MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH,
  MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH,
  NEWSLETTER_CONSENT_NOTICE_VERSION,
  NEWSLETTER_STATUS_LABELS,
  MAX_NEWSLETTER_SEARCH_LENGTH,
  isNewsletterSubscriptionStatus,
} from "./domain";
export type { NewsletterSubscriptionStatus } from "./domain";
export type {
  ValidatedNewsletterSubscriptionInput,
  NewsletterSubscriptionFieldErrors,
  NewsletterSubscriptionValidationResult,
  OptionalNewsletterSubscriptionNameValidationResult,
} from "./domain";

export { DEFAULT_DEFERRED_RETENTION_DAYS, DEFERRED_NOTICE_VERSION, MIN_DEFERRED_RETENTION_DAYS, MAX_DEFERRED_RETENTION_DAYS, ONLINE_RETENTION_DAYS } from "./domain/request-policy";

export { validateNewsletterBudgets } from "./domain/delivery-policy";

export { NEWSLETTER_COPY_LIMITS, NEWSLETTER_SECTION_FIELDS } from "./application/section-copy";

export { NEWSLETTER_PLACEMENTS, newsletterPlacementLabel, type NewsletterPlacement } from "./domain/placement";

export { DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE } from "./application/newsletter-subscription-query-actions";
