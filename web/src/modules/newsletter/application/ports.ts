import type { RateLimitCheckResult, RateLimiter } from "@/lib/rate-limit/types";
import type { TransactionalEmailSendResult } from "../domain/delivery-outcome";
export type { TransactionalEmailSendResult } from "../domain/delivery-outcome";
import type { NewsletterSubscriptionStatus } from "../domain";
import type { NewsletterPlacement } from "../domain/placement";

/** 每輪申請的伺服器來源與不可追溯延長的保存承諾。 */
export type SubscriptionRequest = Readonly<{
  id: string;
  source: "DEFERRED" | "ONLINE";
  noticeVersion: string;
  retentionDays: number;
  expiresAt: Date;
  firstAcceptedAt: Date | null;
  initialDeliveryId?: string | null;
}>;

/** 可安全持久化的 credential 中繼資料；不含可使用的明文 token。 */
export type NewsletterCredential = Readonly<{
  nonce: string;
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  deliveryRequestedAt: Date;
}>;

/** Newsletter credential 的隔離用途。 */
export type NewsletterCredentialPurpose = "confirmation" | "management";

/** 憑證簽發或符合重寄條件時的結果。 */
export type PreparedCredentialDelivery =
  | { action: "issued" | "reused" | "rotated"; token: string; credential: NewsletterCredential }
  | { action: "suppressed" };

/** Application 對 server-only credential 實作的介面。 */
export interface NewsletterCredentialService {
  issue(input: {
    purpose: NewsletterCredentialPurpose;
    subscriptionId: string;
  }): { token: string; credential: NewsletterCredential };
  reconstruct(input: {
    purpose: NewsletterCredentialPurpose;
    subscriptionId: string;
    credential: NewsletterCredential;
  }): string;
  prepareDelivery(input: {
    purpose: NewsletterCredentialPurpose;
    subscriptionId: string;
    existing?: NewsletterCredential | null;
  }): PreparedCredentialDelivery;
  hashToken(token: string): string;
}

/** 訂閱關係含憑證中繼資料，僅供應用層與儲存層交換。 */
export type NewsletterSubscriptionRecord = Readonly<{
  /** 舊資料沒有新版申請中繼資料，不因此取得延後補寄資格。 */
  request?: SubscriptionRequest | null;
  /** 舊申請尚未起算保存期；寄信就緒後由 maintenance 解除。 */
  retentionHeld?: boolean;
  /** 本輪申請的表單位置；舊資料沒有值。 */
  placement?: NewsletterPlacement | null;
  id: string;
  name: string | null;
  email: string;
  status: NewsletterSubscriptionStatus;
  createdAt: Date;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
  consentNoticeVersion: string;
  confirmationCredential: NewsletterCredential | null;
  managementCredential: NewsletterCredential | null;
}>;

/** Application 在 repository transaction 內產生的下一狀態與安全結果。 */
export type NewsletterSubscriptionMutation<Result> = Readonly<{
  record: NewsletterSubscriptionRecord;
  result: Result;
  deliveryRequest?: Readonly<{ batchId?: string; purpose: NewsletterCredentialPurpose; requestedAt: Date }>;
}>;

/** 應用層決定狀態轉移，儲存層在同一交易內保障信箱唯一性與憑證驗證。 */
export interface NewsletterSubscriptionWriteRepository {
  transactByEmail<Result>(params: {
    email: string;
    createId: string;
    mutate: (existing: NewsletterSubscriptionRecord | null) => NewsletterSubscriptionMutation<Result>;
  }): Promise<Result>;
  transactExistingByEmail<Result>(params: {
    email: string;
    mutate: (existing: NewsletterSubscriptionRecord) => NewsletterSubscriptionMutation<Result>;
  }): Promise<Result | null>;
  transactByCredential<Result>(params: {
    purpose: NewsletterCredentialPurpose;
    tokenHash: string;
    mutate: (existing: NewsletterSubscriptionRecord) => NewsletterSubscriptionMutation<Result>;
  }): Promise<Result | null>;
}

export type { CaptchaFailureReason, CaptchaVerifyResult, CaptchaVerifier } from "@/lib/captcha/types";
export type { RateLimitCheckResult };

/** Newsletter 專用限流 port；`sourceKey` 不得是可記錄的原始 IP。 */
export type NewsletterRateLimiter = RateLimiter;

/** 可交給交易信 provider 的完整訊息；不得包含 provider-specific 欄位。 */
export type TransactionalEmailMessage = Readonly<{
  to: string;
  subject: string;
  html: string;
  text: string;
}>;

/** 交易信固定結果；不得把 provider payload、message id 或例外帶回 application。 */


/** Newsletter application 對交易信 provider 的唯一 port。 */
export interface TransactionalEmailSender {
  /** 為 false 時服務商無法排除重複寄送，結果不明的信不可自動重試。 */
  readonly idempotent: boolean;
  send(message: TransactionalEmailMessage, options: { idempotencyKey: string }): Promise<TransactionalEmailSendResult>;
}

/** 後台名單安全 DTO。 */
export type NewsletterSubscriptionListItem = Readonly<{
  id: string;
  name: string | null;
  email: string;
  status: NewsletterSubscriptionStatus;
  consentNoticeVersion: string;
  /** 訂閱表單位置；舊資料沒有值。 */
  placement?: NewsletterPlacement | null;
  createdAt: Date;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
}>;

/** 後台名單查詢結果。 */
export type NewsletterSubscriptionListResult = Readonly<{
  items: readonly NewsletterSubscriptionListItem[];
  total: number;
}>;

/** 後台名單 use case 回傳的實際分頁。 */
export type NewsletterSubscriptionListPage = NewsletterSubscriptionListResult &
  Readonly<{ page: number; pageSize: number; totalPages: number; status: NewsletterSubscriptionStatus }>;

/** 後台依訂閱狀態統計的筆數。 */
export type NewsletterSubscriptionStatusCounts = Readonly<Record<NewsletterSubscriptionStatus, number>>;

/** 後台唯讀名單 repository。 */
export interface NewsletterSubscriptionListRepository {
  list(params: {
    search?: string;
    status: NewsletterSubscriptionStatus;
    page: number;
    pageSize: number;
  }): Promise<NewsletterSubscriptionListResult>;
  countByStatus(): Promise<NewsletterSubscriptionStatusCounts>;
  countGrowth(params: {
    since7Days: Date;
    since30Days: Date;
    /** 應用層由領域政策明確傳入，儲存庫不自行判定目前版本。 */
    currentConsentNoticeVersion: string;
  }): Promise<{ last7Days: number; last30Days: number }>;
}

/** Newsletter retention 的 bounded/batched repository。 */
export interface NewsletterSubscriptionRetentionRepository {
  /** 寄信就緒時讓暫緩中的舊申請由 now 起算保存期；每筆只會起算一次。 */
  startHeldRetention(now: Date): Promise<number>;
  purgeExpiredPending(params: { now: Date; take: number }): Promise<number>;
  clearExpiredCredentials(params: { expiredBefore: Date; take: number }): Promise<number>;
}
