import {
  NEWSLETTER_CONSENT_NOTICE_VERSION,
  validateNewsletterSubscriptionInput,
  type NewsletterSubscriptionFieldErrors,
} from "../domain";
import type { NewsletterPlacement } from "../domain/placement";
import { DEFAULT_DEFERRED_RETENTION_DAYS, DEFERRED_NOTICE_VERSION, ONLINE_RETENTION_DAYS, REQUEST_DAY_MS, getPendingRequestDeadline } from "../domain/request-policy";
import type {
  CaptchaFailureReason,
  CaptchaVerifier,
  NewsletterRateLimiter,
  NewsletterSubscriptionRecord,
  NewsletterSubscriptionWriteRepository,
} from "./ports";

/** Subscribe／manage-request 的泛化 application 結果。 */
export type NewsletterRequestResult =
  | { status: "accepted" }
  | { status: "invalid"; errors: NewsletterSubscriptionFieldErrors }
  | { status: "rate-limited"; retryAfterSeconds: number }
  | { status: "captcha-failed"; reason: CaptchaFailureReason }
  | { status: "unavailable" };

/** 完整寄信設定解析後，application 需要的非秘密文案設定。 */
export type NewsletterEmailContext = Readonly<{ siteUrl: string; privacyEmail: string }>;
/** 收集可用時仍允許寄信未就緒；null acquisition 代表停止收集。 */
export type NewsletterAcquisitionConfig = Readonly<{ delivery: NewsletterEmailContext | null; deferredRetentionDays?: number }>;

/** 建立新 Email aggregate 的最小 PENDING 狀態。 */
function createPendingSubscription(input: {
  id: string;
  email: string;
  now: Date;
  requestId: string;
  deferred: boolean;
  retentionDays: number;
  lastUnsubscribedAt?: Date | null;
  createdAt?: Date;
  placement: NewsletterPlacement | null;
}): NewsletterSubscriptionRecord {
  return {
    // 新一輪一律覆寫位置：沒有提供時清掉前一輪的值
    placement: input.placement,
    id: input.id,
    name: null,
    email: input.email,
    status: "PENDING",
    createdAt: input.createdAt ?? input.now,
    requestedAt: input.now,
    confirmedAt: null,
    lastUnsubscribedAt: input.lastUnsubscribedAt ?? null,
    consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
    confirmationCredential: null,
    managementCredential: null,
    request: {
      id: input.requestId,
      source: input.deferred ? "DEFERRED" : "ONLINE",
      noticeVersion: input.deferred ? DEFERRED_NOTICE_VERSION : NEWSLETTER_CONSENT_NOTICE_VERSION,
      retentionDays: input.deferred ? input.retentionDays : ONLINE_RETENTION_DAYS,
      expiresAt: new Date(input.now.getTime() + (input.deferred ? input.retentionDays : ONLINE_RETENTION_DAYS) * REQUEST_DAY_MS),
      firstAcceptedAt: null,
    },
  };
}

/** 建立 Newsletter application use cases。 */
export type NewsletterAcquisitionDependencies = {
  writeRepo: NewsletterSubscriptionWriteRepository;
  captchaVerifier: CaptchaVerifier;
  rateLimiter: NewsletterRateLimiter;
  getAcquisitionConfig: () => Promise<NewsletterAcquisitionConfig | null>;
  now: () => Date;
  createId: () => string;
};

/** 建立公開訂閱申請與管理連結申請 actions。 */
export function createSubscriptionAcquisitionActions(deps: NewsletterAcquisitionDependencies) {
  /**
   * 共用公開 request 前置檢查，固定 input → rate limit → CAPTCHA → availability 順序。
   * 只有成功結果可進入 repository，失敗結果不攜帶 Email 存在性。
   */
  async function validateAcquisitionRequest(input: {
    email: string;
    captchaToken?: string | null;
    sourceKey: string;
    hostname?: string;
  }): Promise<
    | { ok: true; email: string; config: NewsletterAcquisitionConfig }
    | { ok: false; result: Exclude<NewsletterRequestResult, { status: "accepted" }> }
  > {
    const validation = validateNewsletterSubscriptionInput({ email: input.email });
    if (!validation.ok) return { ok: false, result: { status: "invalid", errors: validation.errors } };

    const rateLimit = await deps.rateLimiter.check(input.sourceKey);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        result: { status: "rate-limited", retryAfterSeconds: rateLimit.retryAfterSeconds },
      };
    }
    const captcha = await deps.captchaVerifier.verify(input.captchaToken, { hostname: input.hostname });
    if (!captcha.ok) {
      return captcha.reason === "not-configured"
        ? { ok: false, result: { status: "unavailable" } }
        : { ok: false, result: { status: "captcha-failed", reason: captcha.reason } };
    }
    const config = await deps.getAcquisitionConfig();
    if (!config) return { ok: false, result: { status: "unavailable" } };
    return { ok: true, email: validation.value.email, config };
  }

  return {

    /** Email-only 訂閱申請；所有既有狀態都收斂為相同 accepted 語意。 */
    async subscribe(input: {
      email: string;
      retentionDays?: number;
      placement?: NewsletterPlacement;
      captchaToken?: string | null;
      sourceKey: string;
      hostname?: string;
    }): Promise<NewsletterRequestResult> {
      const validated = await validateAcquisitionRequest(input);
      if (!validated.ok) return validated.result;

      const now = deps.now();
      const createId = deps.createId();
      const requestId = deps.createId();
      const policyDays = validated.config.deferredRetentionDays ?? DEFAULT_DEFERRED_RETENTION_DAYS;
      // 客戶端只能縮短保存承諾，不能覆寫伺服器政策或取得補寄資格。
      const retentionDays = Math.min(policyDays, input.retentionDays ?? DEFAULT_DEFERRED_RETENTION_DAYS);
      const deferred = !validated.config.delivery;
      await deps.writeRepo.transactByEmail<null>({
        email: validated.email,
        createId,
        mutate(existing) {
          // 保存期尚未起算的舊申請沒有可沿用的期限；重提即依本次聲明建立新一輪。
          const held = existing?.retentionHeld === true;
          const settled = existing?.status === "CONFIRMED"
            || existing?.status === "PENDING" && !held && getPendingRequestDeadline(existing).getTime() <= now.getTime();
          if (settled) return { record: existing, result: null };

          const pending = existing?.status === "PENDING" && !held ? existing : createPendingSubscription({
            id: existing?.id ?? createId,
            email: existing?.email ?? validated.email,
            now,
            requestId,
            deferred,
            retentionDays,
            createdAt: existing?.createdAt,
            lastUnsubscribedAt: existing?.lastUnsubscribedAt,
            placement: input.placement ?? null,
          });
          if (!deferred) {
            return { record: pending, result: null, deliveryRequest: { purpose: "confirmation", requestedAt: now } };
          }
          return {
            record: {
              ...pending,
              request: {
                id: pending.request?.id ?? requestId,
                source: "DEFERRED",
                noticeVersion: DEFERRED_NOTICE_VERSION,
                retentionDays: pending.request?.retentionDays ?? ONLINE_RETENTION_DAYS,
                expiresAt: getPendingRequestDeadline(pending),
                firstAcceptedAt: pending.request?.firstAcceptedAt ?? null,
                initialDeliveryId: pending.request?.initialDeliveryId ?? null,
              },
            },
            result: null,
          };
        },
      });

      return { status: "accepted" };
    },


    /** 為目前 CONFIRMED 的 Email 申請管理連結，其他狀態保持泛化 accepted。 */
    async requestManagement(input: {
      email: string;
      captchaToken?: string | null;
      sourceKey: string;
      hostname?: string;
    }): Promise<NewsletterRequestResult> {
      const validated = await validateAcquisitionRequest(input);
      if (!validated.ok) return validated.result;

      if (!validated.config.delivery) return { status: "unavailable" };

      await deps.writeRepo.transactExistingByEmail({
        email: validated.email,
        mutate(existing) {
          return {
            record: existing,
            result: null,
            ...(existing.status === "CONFIRMED"
              ? { deliveryRequest: { purpose: "management" as const, requestedAt: deps.now() } }
              : {}),
          };
        },
      });
      return { status: "accepted" };
    },

  };
}
