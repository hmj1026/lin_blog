/**
 * 可供瀏覽器與伺服器共用的訂閱關係規則。
 * 本模組不依賴 Prisma、Next.js 或 Node.js API，可安全供 client validation 共用。
 */

/** 確認頁選填姓名的最大長度。 */
export const MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH = 100;

/** Email 最大長度（依 RFC 5321 慣例上限）。 */
export const MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH = 254;

/** 目前 Newsletter 同意聲明版本；persistence、確認頁與隱私頁皆應引用此 SSOT。 */
export const NEWSLETTER_CONSENT_NOTICE_VERSION = "2026-09-05-v1";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 訂閱關係涵蓋待確認、已確認與已取消的讀者。 */
export type NewsletterSubscriptionStatus = "PENDING" | "CONFIRMED" | "UNSUBSCRIBED";

/** 已驗證且正規化後的 Email-only 訂閱申請。 */
export type ValidatedNewsletterSubscriptionInput = Readonly<{ email: string }>;

/** Email 申請的欄位層級驗證錯誤。 */
export type NewsletterSubscriptionFieldErrors = Readonly<{ email?: string }>;

/** Email-only 訂閱申請的驗證結果。 */
export type NewsletterSubscriptionValidationResult =
  | { ok: true; value: ValidatedNewsletterSubscriptionInput }
  | { ok: false; errors: NewsletterSubscriptionFieldErrors };

/** 確認頁選填姓名的驗證結果；空白值正規化為 `null`。 */
export type OptionalNewsletterSubscriptionNameValidationResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

/** 追蹤訂閱意願與同意聲明的變化。 */
export type NewsletterSubscriptionLifecycle = Readonly<{
  name: string | null;
  status: NewsletterSubscriptionStatus;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
  consentNoticeVersion: string;
}>;

/** 將 Email 正規化為 trim 後的小寫字串。 */
export function normalizeNewsletterSubscriptionEmail(input: string): string {
  return input.trim().toLowerCase();
}

/** 後台名單與匯出顯示的狀態名稱。 */
export const NEWSLETTER_STATUS_LABELS: Record<NewsletterSubscriptionStatus, string> = {
  PENDING: "待確認",
  CONFIRMED: "已確認",
  UNSUBSCRIBED: "已取消",
};

/** 後台名單與匯出的搜尋字串長度上限，避免以超長字串探測或施壓底層查詢。 */
export const MAX_NEWSLETTER_SEARCH_LENGTH = 200;

export function isNewsletterSubscriptionStatus(input: unknown): input is NewsletterSubscriptionStatus {
  return input === "PENDING" || input === "UNSUBSCRIBED" || input === "CONFIRMED";
}

/** 將不可信 status query 收斂為已知值，缺省與非法值皆回到 CONFIRMED。 */
export function normalizeNewsletterSubscriptionStatus(input: string | undefined): NewsletterSubscriptionStatus {
  return isNewsletterSubscriptionStatus(input) ? input : "CONFIRMED";
}

/** 驗證並正規化 Email-only 訂閱申請。 */
export function validateNewsletterSubscriptionInput(input: { email: string; name?: string }): NewsletterSubscriptionValidationResult {
  const rawEmail = typeof input.email === "string" ? input.email : "";
  const normalizedEmail = normalizeNewsletterSubscriptionEmail(rawEmail);

  if (!normalizedEmail) {
    return { ok: false, errors: Object.freeze({ email: "Email 為必填欄位" }) };
  }
  if (normalizedEmail.length > MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH) {
    return {
      ok: false,
      errors: Object.freeze({ email: `Email 長度不得超過 ${MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH} 字元` }),
    };
  }
  if (!EMAIL_RE.test(normalizedEmail)) {
    return { ok: false, errors: Object.freeze({ email: "Email 格式不正確" }) };
  }

  return { ok: true, value: Object.freeze({ email: normalizedEmail }) };
}

/** 驗證確認頁的選填姓名，並將省略或純空白輸入正規化為 `null`。 */
export function validateOptionalNewsletterSubscriptionName(input: unknown): OptionalNewsletterSubscriptionNameValidationResult {
  if (input === undefined || input === null) return { ok: true, value: null };
  if (typeof input !== "string") return { ok: false, error: "姓名格式不正確" };

  const trimmedName = input.trim();
  if (!trimmedName) return { ok: true, value: null };
  if (trimmedName.length > MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH) {
    return { ok: false, error: `姓名長度不得超過 ${MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH} 字元` };
  }
  return { ok: true, value: trimmedName };
}

/** 判斷一般讀者操作是否為合法生命週期轉移。 */
export function canTransitionNewsletterSubscriptionStatus(current: NewsletterSubscriptionStatus, next: NewsletterSubscriptionStatus): boolean {
  return (
    (current === "PENDING" && next === "CONFIRMED") ||
    (current === "CONFIRMED" && next === "UNSUBSCRIBED") ||
    (current === "UNSUBSCRIBED" && next === "PENDING")
  );
}

/** 已確認訂閱且接受現行同意聲明，可接收文章通知。 */
export type DeliverableSubscriber = Readonly<{
  status: "CONFIRMED";
  consentNoticeVersion: typeof NEWSLETTER_CONSENT_NOTICE_VERSION;
}>;

/** 同意聲明更新後，讀者須重新確認才能接收文章通知。 */
export function isDeliverableSubscriber(
  input: Pick<NewsletterSubscriptionLifecycle, "status" | "consentNoticeVersion">,
): input is DeliverableSubscriber {
  return input.status === "CONFIRMED" && input.consentNoticeVersion === NEWSLETTER_CONSENT_NOTICE_VERSION;
}
