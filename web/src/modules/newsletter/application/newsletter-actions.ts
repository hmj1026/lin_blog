import {
  NEWSLETTER_CONSENT_NOTICE_VERSION,
  validateSubscriberInput,
  type SubscriberFieldErrors,
} from "../domain";
import { DEFAULT_DEFERRED_RETENTION_DAYS, DEFERRED_NOTICE_VERSION, ONLINE_RETENTION_DAYS, REQUEST_DAY_MS, getPendingRequestDeadline } from "../domain/request-policy";
import type {
  CaptchaFailureReason,
  CaptchaVerifier,
  NewsletterCredentialPurpose,
  NewsletterCredentialService,
  NewsletterRateLimiter,
  SubscriberListRepository,
  SubscriberRecord,
  SubscriberRetentionRepository,
  SubscriberWriteRepository,
  TransactionalEmailMessage,
} from "./ports";
import { createRetentionActions } from "./retention-actions";
import { createSubscriberQueryActions } from "./subscriber-query-actions";
import { createSubscriptionLifecycleActions } from "./subscription-lifecycle-actions";

export { DEFAULT_SUBSCRIBER_PAGE_SIZE, MAX_SUBSCRIBER_PAGE, MAX_SUBSCRIBER_PAGE_SIZE } from "./subscriber-query-actions";

/** 回應送出後才可執行的交易信命令。 */
export type NewsletterDeliveryCommand = Readonly<{
  purpose: NewsletterCredentialPurpose;
  message: TransactionalEmailMessage;
}>;

/** Subscribe／manage-request 的泛化 application 結果。 */
export type NewsletterRequestResult =
  | { status: "accepted"; delivery: NewsletterDeliveryCommand | null }
  | { status: "invalid"; errors: SubscriberFieldErrors }
  | { status: "rate-limited"; retryAfterSeconds: number }
  | { status: "captcha-failed"; reason: CaptchaFailureReason }
  | { status: "unavailable" };

/** Confirm 的 application 結果。 */
export type ConfirmSubscriptionResult =
  | { status: "confirmed" }
  | { status: "invalid-input" }
  | { status: "invalid-or-expired" };

/** Unsubscribe 的 application 結果。 */
export type UnsubscribeResult = { status: "unsubscribed" } | { status: "invalid-or-expired" };

/** 完整寄信設定解析後，application 需要的非秘密文案設定。 */
export type NewsletterEmailContext = Readonly<{ siteUrl: string; privacyEmail: string }>;
/** 收集可用時仍允許寄信未就緒；null acquisition 代表停止收集。 */
export type NewsletterAcquisitionConfig = Readonly<{ delivery: NewsletterEmailContext | null; deferredRetentionDays?: number }>;

/** 建立新 Email aggregate 的最小 PENDING 狀態。 */
function createPendingSubscriber(input: {
  id: string;
  email: string;
  now: Date;
  requestId: string;
  deferred: boolean;
  retentionDays: number;
  lastUnsubscribedAt?: Date | null;
  createdAt?: Date;
}): SubscriberRecord {
  return {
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
export type NewsletterUseCaseDependencies = {
  writeRepo: SubscriberWriteRepository;
  captchaVerifier: CaptchaVerifier;
  rateLimiter: NewsletterRateLimiter;
  credentialService: NewsletterCredentialService;
  getAcquisitionConfig: () => Promise<NewsletterAcquisitionConfig | null>;
  now: () => Date;
  createId: () => string;
  listRepo?: SubscriberListRepository;
  retentionRepo?: SubscriberRetentionRepository;
};

/** 建立 Newsletter 各項 application actions，供穩定 façade 組成。 */
export function createNewsletterActions(deps: NewsletterUseCaseDependencies) {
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
    const validation = validateSubscriberInput({ email: input.email });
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
    ...createRetentionActions(deps),

    /** Email-only 訂閱申請；所有既有狀態都收斂為相同 accepted 語意。 */
    async subscribe(input: {
      email: string;
      retentionDays?: number;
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
      await deps.writeRepo.transactByEmail<{ token: null }>({
        email: validated.email,
        createId,
        mutate(existing) {
          if (existing?.status === "CONFIRMED") {
            return { record: existing, result: { token: null } };
          }
          if (existing?.status === "PENDING" && getPendingRequestDeadline(existing).getTime() <= now.getTime()) {
            return { record: existing, result: { token: null } };
          }

          let pending =
            !existing
              ? createPendingSubscriber({ id: createId, email: validated.email, now, requestId, deferred: !validated.config.delivery, retentionDays })
              : existing.status === "UNSUBSCRIBED"
                ? createPendingSubscriber({
                    id: existing.id,
                    email: existing.email,
                    now,
                    requestId,
                    deferred: !validated.config.delivery,
                    retentionDays,
                    createdAt: existing.createdAt,
                    lastUnsubscribedAt: existing.lastUnsubscribedAt,
                  })
                : existing;
          if (!validated.config.delivery) {
            pending = {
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
            };
          }
          if (!validated.config.delivery) return { record: pending, result: { token: null } };
          return {
            record: pending,
            result: { token: null },
            deliveryRequest: { purpose: "confirmation", requestedAt: now },
          };
        },
      });

      return { status: "accepted", delivery: null };
    },

    ...createSubscriptionLifecycleActions(deps),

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
      return { status: "accepted", delivery: null };
    },

    ...createSubscriberQueryActions(deps),
  };
}
