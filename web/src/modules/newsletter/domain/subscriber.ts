/**
 * Newsletter 訂閱者的純 domain 規則。
 * 本模組不依賴 Prisma、Next.js 或 Node.js API，可安全供 client validation 共用。
 */

/** 確認頁選填姓名的最大長度。 */
export const MAX_SUBSCRIBER_NAME_LENGTH = 100;

/** Email 最大長度（依 RFC 5321 慣例上限）。 */
export const MAX_SUBSCRIBER_EMAIL_LENGTH = 254;

/** 目前 Newsletter 同意聲明版本；persistence、確認頁與隱私頁皆應引用此 SSOT。 */
export const NEWSLETTER_CONSENT_NOTICE_VERSION = "2026-09-05-v1";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Subscriber aggregate 目前可處於的生命週期狀態。 */
export type SubscriberStatus = "PENDING" | "CONFIRMED" | "UNSUBSCRIBED";

/** 已驗證且正規化後的 Email-only 訂閱申請。 */
export type ValidatedSubscriberInput = Readonly<{ email: string }>;

/** Email 申請的欄位層級驗證錯誤。 */
export type SubscriberFieldErrors = Readonly<{ email?: string }>;

/** Email-only 訂閱申請的驗證結果。 */
export type SubscriberValidationResult =
  | { ok: true; value: ValidatedSubscriberInput }
  | { ok: false; errors: SubscriberFieldErrors };

/** 確認頁選填姓名的驗證結果；空白值正規化為 `null`。 */
export type OptionalSubscriberNameValidationResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

/** Subscriber aggregate 的生命週期欄位。 */
export type SubscriberLifecycle = Readonly<{
  name: string | null;
  status: SubscriberStatus;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
  consentNoticeVersion: string;
}>;

/** 將 Email 正規化為 trim 後的小寫字串。 */
export function normalizeSubscriberEmail(input: string): string {
  return input.trim().toLowerCase();
}

/** 將不可信 status query 收斂為已知值，缺省與非法值皆回到 CONFIRMED。 */
export function normalizeSubscriberStatus(input: string | undefined): SubscriberStatus {
  return input === "PENDING" || input === "UNSUBSCRIBED" || input === "CONFIRMED"
    ? input
    : "CONFIRMED";
}

/** 驗證並正規化 Email-only 訂閱申請。 */
export function validateSubscriberInput(input: { email: string; name?: string }): SubscriberValidationResult {
  const rawEmail = typeof input.email === "string" ? input.email : "";
  const normalizedEmail = normalizeSubscriberEmail(rawEmail);

  if (!normalizedEmail) {
    return { ok: false, errors: Object.freeze({ email: "Email 為必填欄位" }) };
  }
  if (normalizedEmail.length > MAX_SUBSCRIBER_EMAIL_LENGTH) {
    return {
      ok: false,
      errors: Object.freeze({ email: `Email 長度不得超過 ${MAX_SUBSCRIBER_EMAIL_LENGTH} 字元` }),
    };
  }
  if (!EMAIL_RE.test(normalizedEmail)) {
    return { ok: false, errors: Object.freeze({ email: "Email 格式不正確" }) };
  }

  return { ok: true, value: Object.freeze({ email: normalizedEmail }) };
}

/** 驗證確認頁的選填姓名，並將省略或純空白輸入正規化為 `null`。 */
export function validateOptionalSubscriberName(input: unknown): OptionalSubscriberNameValidationResult {
  if (input === undefined || input === null) return { ok: true, value: null };
  if (typeof input !== "string") return { ok: false, error: "姓名格式不正確" };

  const trimmedName = input.trim();
  if (!trimmedName) return { ok: true, value: null };
  if (trimmedName.length > MAX_SUBSCRIBER_NAME_LENGTH) {
    return { ok: false, error: `姓名長度不得超過 ${MAX_SUBSCRIBER_NAME_LENGTH} 字元` };
  }
  return { ok: true, value: trimmedName };
}

/** 判斷一般讀者操作是否為合法生命週期轉移。 */
export function canTransitionSubscriberStatus(current: SubscriberStatus, next: SubscriberStatus): boolean {
  return (
    (current === "PENDING" && next === "CONFIRMED") ||
    (current === "CONFIRMED" && next === "UNSUBSCRIBED") ||
    (current === "UNSUBSCRIBED" && next === "PENDING")
  );
}

/** 判斷 Subscriber 是否符合目前 Newsletter 的可寄送資格。 */
export function isSubscriberDeliverable(input: Pick<SubscriberLifecycle, "status" | "consentNoticeVersion">): boolean {
  return input.status === "CONFIRMED" && input.consentNoticeVersion === NEWSLETTER_CONSENT_NOTICE_VERSION;
}
