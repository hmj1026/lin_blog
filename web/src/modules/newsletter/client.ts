/**
 * Newsletter 模組的 client-safe 公開介面：僅限純 domain 驗證邏輯與共用常數。
 *
 * 「use client」元件需要與伺服器共用同一份驗證規則（SSOT）時，
 * 一律從本 barrel 匯入；本檔案 MUST NOT 匯入 server-only、Prisma
 * 或模組組合根（index.ts）。伺服器端請改用 `@/modules/newsletter`。
 */
export {
  validateNewsletterSubscriptionInput,
  validateSubscriberInput,
  validateOptionalNewsletterSubscriptionName,
  validateOptionalSubscriberName,
  normalizeNewsletterSubscriptionEmail,
  normalizeSubscriberEmail,
  normalizeNewsletterSubscriptionStatus,
  normalizeSubscriberStatus,
  MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH,
  MAX_SUBSCRIBER_NAME_LENGTH,
  MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH,
  MAX_SUBSCRIBER_EMAIL_LENGTH,
  NEWSLETTER_CONSENT_NOTICE_VERSION,
} from "./domain";
export type {
  ValidatedNewsletterSubscriptionInput,
  ValidatedSubscriberInput,
  NewsletterSubscriptionFieldErrors,
  SubscriberFieldErrors,
  NewsletterSubscriptionValidationResult,
  SubscriberValidationResult,
  OptionalNewsletterSubscriptionNameValidationResult,
  OptionalSubscriberNameValidationResult,
} from "./domain";

export { DEFAULT_DEFERRED_RETENTION_DAYS, DEFERRED_NOTICE_VERSION, MIN_DEFERRED_RETENTION_DAYS, MAX_DEFERRED_RETENTION_DAYS } from "./domain/request-policy";

export { validateNewsletterBudgets } from "./domain/delivery-policy";

export { DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE, DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE as DEFAULT_SUBSCRIBER_PAGE_SIZE } from "./application/newsletter-subscription-query-actions";
