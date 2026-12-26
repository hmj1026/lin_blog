import type { NewsletterCredential, NewsletterCredentialService, NewsletterSubscriptionRecord, TransactionalEmailMessage, TransactionalEmailSender, TransactionalEmailSendResult } from "./ports";
import type { NewsletterEmailContext } from "./use-cases";

/** 每個工作是一個穩定 provider 冪等識別；不含 Email 或明文憑證。 */
export type DeliveryJobRecord = Readonly<{
  batchId?: string | null; id: string; subscriptionId: string | null; purpose: string; requestId: string | null; confirmedAt: Date | null;
  status: "QUEUED" | "RETRYABLE" | "SENDING" | "ACCEPTED" | "FAILED" | "UNKNOWN" | "CANCELLED" | "EXPIRED";
  firstAttemptAt: Date | null; lastAttemptAt: Date | null; nextAttemptAt: Date | null; quotaReservedAt: Date | null; uncertain: boolean; errorCode: string | null;
  idempotencyKey: string; attempts: number; configurationFingerprint: string | null; payloadFingerprint: string | null; siteName: string | null;
  credentialNonce: string | null; credentialIssuedAt: Date | null; credentialExpiresAt: Date | null; credentialTokenHash: string | null;
}>;

/** 只存在 worker 記憶體的已驗證依賴。 */
export type DeliveryRuntime = Readonly<{
  testRecipient?: string; fingerprint: string; context: NewsletterEmailContext & { siteName: string }; credentialService: NewsletterCredentialService; sender: TransactionalEmailSender;
}>;

/** Application 在持有 NewsletterSubscription 鎖時產生的寄送決策。 */
export type DispatchPreparation =
  | { kind: "ready"; message: TransactionalEmailMessage; credential: NewsletterCredential | null; payloadFingerprint: string; siteName: string }
  | { kind: "defer"; until: Date }
  | { kind: "cancel"; code: "INELIGIBLE" | "REQUEST_EXPIRED" | "PAYLOAD_CHANGED" | "RETRY_WINDOW_EXPIRED" | "RETRY_UNSAFE" | "TOKEN_EXPIRED" };

/** 原子開始 provider attempt 後，才將明文訊息交還 application。 */
export type DispatchClaim =
  | { kind: "ready"; jobId: string; idempotencyKey: string; message: TransactionalEmailMessage; validUntil: Date; reservedAt: Date; previousJob: DeliveryJobRecord; previousCredential: NewsletterCredential | null }
  | { kind: "wait"; milliseconds: number }
  | { kind: "skipped" }
  | { kind: "idle"; reason: string | null };

/** 單次 worker 的無個資統計。 */
export type DeliveryRunResult = { attempts: number; accepted: number; failed: number; unknown: number; skipped: number; blocked: string | null };

/** 後台可查看的 aggregate 狀態，不包含工作收件人、憑證或設定指紋。 */
export type DeliveryStatus = Readonly<{
  counts: Record<string, number>;
  worker: { lastStartedAt: Date | null; lastFinishedAt: Date | null; lastAttempts: number; lastAccepted: number; lastErrorCode: string | null; pauseCode: string | null; pausedUntil: Date | null } | null;
}>;

/** PostgreSQL 負責原子 lease、NewsletterSubscription 鎖、配額與工作寫入。 */
export interface NewsletterDeliveryRepository {
  acquireWorker(input: { owner: string; now: Date; leaseUntil: Date }): Promise<boolean>;
  startNext(input: {
    owner: string; now: Date; clock: () => Date; deadline: Date; fingerprint: string;
    prepare: (job: DeliveryJobRecord, subscription: NewsletterSubscriptionRecord | null, now: Date) => DispatchPreparation;
  }): Promise<DispatchClaim>;
  abortUnsent(input: { now: Date; owner: string; jobId: string; previousJob: DeliveryJobRecord; previousCredential: NewsletterCredential | null }): Promise<void>;
  finishAttempt(input: { owner: string; jobId: string; now: Date; fingerprint: string; result: TransactionalEmailSendResult }): Promise<void>;
  releaseWorker(input: { owner: string; now: Date; result: DeliveryRunResult; errorCode: string | null }): Promise<void>;
  getStatus(): Promise<DeliveryStatus>;
}
