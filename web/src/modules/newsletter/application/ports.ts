import type { TransactionalEmailSendResult } from "../domain/delivery-outcome";
export type { TransactionalEmailSendResult } from "../domain/delivery-outcome";
import type { SubscriberStatus } from "../domain";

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
    subscriberId: string;
  }): { token: string; credential: NewsletterCredential };
  reconstruct(input: {
    purpose: NewsletterCredentialPurpose;
    subscriberId: string;
    credential: NewsletterCredential;
  }): string;
  prepareDelivery(input: {
    purpose: NewsletterCredentialPurpose;
    subscriberId: string;
    existing?: NewsletterCredential | null;
  }): PreparedCredentialDelivery;
  hashToken(token: string): string;
}

/** 儲存層的 Subscriber aggregate；只在 application/infrastructure 邊界內流動。 */
export type SubscriberRecord = Readonly<{
  /** 舊資料沒有新版申請中繼資料，不因此取得延後補寄資格。 */
  request?: SubscriptionRequest | null;
  /** 舊申請尚未起算保存期；寄信就緒後由 maintenance 解除。 */
  retentionHeld?: boolean;
  id: string;
  name: string | null;
  email: string;
  status: SubscriberStatus;
  createdAt: Date;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
  consentNoticeVersion: string;
  confirmationCredential: NewsletterCredential | null;
  managementCredential: NewsletterCredential | null;
}>;

/** Application 在 repository transaction 內產生的下一狀態與安全結果。 */
export type SubscriberMutation<Result> = Readonly<{
  record: SubscriberRecord;
  result: Result;
  deliveryRequest?: Readonly<{ batchId?: string; purpose: NewsletterCredentialPurpose; requestedAt: Date }>;
}>;

/**
 * Subscriber 原子寫入 port。
 * Mutation callback 由 application 定義狀態機，具體 repository 負責 transaction、
 * 唯一 Email 與 credential hash 的併發邊界。
 */
export interface SubscriberWriteRepository {
  transactByEmail<Result>(params: {
    email: string;
    createId: string;
    mutate: (existing: SubscriberRecord | null) => SubscriberMutation<Result>;
  }): Promise<Result>;
  transactExistingByEmail<Result>(params: {
    email: string;
    mutate: (existing: SubscriberRecord) => SubscriberMutation<Result>;
  }): Promise<Result | null>;
  transactByCredential<Result>(params: {
    purpose: NewsletterCredentialPurpose;
    tokenHash: string;
    mutate: (existing: SubscriberRecord) => SubscriberMutation<Result>;
  }): Promise<Result | null>;
}

/** CAPTCHA 驗證失敗原因；只供內部判斷，不得原樣回傳。 */
export type CaptchaFailureReason =
  | "missing-token"
  | "invalid-token"
  | "hostname-mismatch"
  | "provider-error"
  | "not-configured";

/** CAPTCHA 驗證結果。 */
export type CaptchaVerifyResult = { ok: true } | { ok: false; reason: CaptchaFailureReason };

/** CAPTCHA 驗證 port。 */
export interface CaptchaVerifier {
  verify(token: string | null | undefined, context?: { hostname?: string }): Promise<CaptchaVerifyResult>;
}

/** 限流檢查結果。 */
export type RateLimitCheckResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Newsletter 專用限流 port；`sourceKey` 不得是可記錄的原始 IP。 */
export interface NewsletterRateLimiter {
  check(sourceKey: string): Promise<RateLimitCheckResult>;
}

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
  send(message: TransactionalEmailMessage, options: { idempotencyKey: string }): Promise<TransactionalEmailSendResult>;
}

/** 後台名單安全 DTO。 */
export type SubscriberListItem = Readonly<{
  id: string;
  name: string | null;
  email: string;
  status: SubscriberStatus;
  consentNoticeVersion: string;
  createdAt: Date;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
}>;

/** 後台名單查詢結果。 */
export type SubscriberListResult = Readonly<{
  items: readonly SubscriberListItem[];
  total: number;
}>;

/** 後台名單 use case 回傳的實際分頁。 */
export type SubscriberListPage = SubscriberListResult &
  Readonly<{ page: number; pageSize: number; totalPages: number; status: SubscriberStatus }>;

/** 各 Subscriber 狀態的 aggregate counts。 */
export type SubscriberStatusCounts = Readonly<Record<SubscriberStatus, number>>;

/** 後台唯讀名單 repository。 */
export interface SubscriberListRepository {
  list(params: {
    search?: string;
    status: SubscriberStatus;
    page: number;
    pageSize: number;
  }): Promise<SubscriberListResult>;
  countByStatus(): Promise<SubscriberStatusCounts>;
  countGrowth(params: {
    since7Days: Date;
    since30Days: Date;
    /** 應用層由領域政策明確傳入，儲存庫不自行判定目前版本。 */
    currentConsentNoticeVersion: string;
  }): Promise<{ last7Days: number; last30Days: number }>;
}

/** Newsletter retention 的 bounded/batched repository。 */
export interface SubscriberRetentionRepository {
  /** 寄信就緒時讓暫緩中的舊申請由 now 起算保存期；每筆只會起算一次。 */
  startHeldRetention(now: Date): Promise<number>;
  purgeExpiredPending(params: { now: Date; take: number }): Promise<number>;
  clearExpiredCredentials(params: { expiredBefore: Date; take: number }): Promise<number>;
}
