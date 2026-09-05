import { computeTotalPages, resolveOverflowPage } from "@/lib/server/pagination-utils";
import {
  NEWSLETTER_CONSENT_NOTICE_VERSION,
  normalizeSubscriberStatus,
  validateOptionalSubscriberName,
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
  SubscriberListItem,
  SubscriberListPage,
  SubscriberListRepository,
  SubscriberRecord,
  SubscriberRetentionRepository,
  SubscriberStatusCounts,
  SubscriberWriteRepository,
  TransactionalEmailMessage,
} from "./ports";

export type NewsletterUseCases = ReturnType<typeof createNewsletterUseCases>;

/** 後台名單預設每頁筆數。 */
export const DEFAULT_SUBSCRIBER_PAGE_SIZE = 20;
/** 後台名單每頁筆數上限。 */
export const MAX_SUBSCRIBER_PAGE_SIZE = 50;
/** 後台名單頁碼安全上限。 */
export const MAX_SUBSCRIBER_PAGE = 10_000;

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

function clampPage(page: number | undefined): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(MAX_SUBSCRIBER_PAGE, Math.max(1, Math.trunc(page as number)));
}

function clampPageSize(pageSize: number | undefined): number {
  if (!Number.isFinite(pageSize)) return DEFAULT_SUBSCRIBER_PAGE_SIZE;
  return Math.min(MAX_SUBSCRIBER_PAGE_SIZE, Math.max(1, Math.trunc(pageSize as number)));
}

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

/** 將 repository record 白名單映射為後台安全 DTO。 */
function toSafeListItem(record: SubscriberListItem): SubscriberListItem {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    status: record.status,
    consentNoticeVersion: record.consentNoticeVersion,
    createdAt: record.createdAt,
    requestedAt: record.requestedAt,
    confirmedAt: record.confirmedAt,
    lastUnsubscribedAt: record.lastUnsubscribedAt,
  };
}

/** 建立 Newsletter application use cases。 */
export function createNewsletterUseCases(deps: {
  writeRepo: SubscriberWriteRepository;
  captchaVerifier: CaptchaVerifier;
  rateLimiter: NewsletterRateLimiter;
  credentialService: NewsletterCredentialService;
  getAcquisitionConfig: () => Promise<NewsletterAcquisitionConfig | null>;
  now: () => Date;
  createId: () => string;
  listRepo?: SubscriberListRepository;
  retentionRepo?: SubscriberRetentionRepository;
}) {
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
    /** 透過 Newsletter application 邊界清除逾期申請，失敗由 maintenance 隔離。 */
    async purgeExpiredPending(params: { now: Date; take: number }): Promise<number> {
      if (!deps.retentionRepo) throw new Error("retentionRepo is not configured for this NewsletterUseCases instance");
      return deps.retentionRepo.purgeExpiredPending(params);
    },

    /** 清除已到期且冷卻結束的憑證，僅回傳清理筆數。 */
    async clearExpiredCredentials(params: { expiredBefore: Date; take: number }): Promise<number> {
      if (!deps.retentionRepo) throw new Error("retentionRepo is not configured for this NewsletterUseCases instance");
      return deps.retentionRepo.clearExpiredCredentials(params);
    },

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

    /** 以 confirmation token 明確確認訂閱；合法重播維持冪等成功。 */
    async confirm(input: { token: string; name?: unknown }): Promise<ConfirmSubscriptionResult> {
      const name = validateOptionalSubscriberName(input.name);
      if (!name.ok) return { status: "invalid-input" };
      if (typeof input.token !== "string" || !input.token.trim()) return { status: "invalid-or-expired" };

      const now = deps.now();
      const result = await deps.writeRepo.transactByCredential({
        purpose: "confirmation",
        tokenHash: deps.credentialService.hashToken(input.token),
        mutate(existing) {
          const credential = existing.confirmationCredential;
          if (!credential || credential.expiresAt.getTime() <= now.getTime()) {
            return { record: existing, result: "invalid" as const };
          }
          if (existing.status === "CONFIRMED") {
            return { record: existing, result: "confirmed" as const };
          }
          if (existing.status !== "PENDING") {
            return { record: existing, result: "invalid" as const };
          }
          if (getPendingRequestDeadline(existing).getTime() <= now.getTime()) {
            return { record: existing, result: "invalid" as const };
          }
          return {
            record: {
              ...existing,
              name: name.value,
              status: "CONFIRMED" as const,
              confirmedAt: now,
              consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
            },
            result: "confirmed" as const,
          };
        },
      });
      return result === "confirmed" ? { status: "confirmed" } : { status: "invalid-or-expired" };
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
      return { status: "accepted", delivery: null };
    },

    /** 以 management token 明確取消；合法重播維持冪等成功。 */
    async unsubscribe(input: { token: string }): Promise<UnsubscribeResult> {
      if (typeof input.token !== "string" || !input.token.trim()) return { status: "invalid-or-expired" };
      const now = deps.now();
      const result = await deps.writeRepo.transactByCredential({
        purpose: "management",
        tokenHash: deps.credentialService.hashToken(input.token),
        mutate(existing) {
          const credential = existing.managementCredential;
          if (!credential || credential.expiresAt.getTime() <= now.getTime()) {
            return { record: existing, result: "invalid" as const };
          }
          if (existing.status === "UNSUBSCRIBED") {
            return { record: existing, result: "unsubscribed" as const };
          }
          if (existing.status !== "CONFIRMED") {
            return { record: existing, result: "invalid" as const };
          }
          return {
            record: {
              ...existing,
              name: null,
              status: "UNSUBSCRIBED" as const,
              lastUnsubscribedAt: now,
              confirmationCredential: null,
            },
            result: "unsubscribed" as const,
          };
        },
      });
      return result === "unsubscribed" ? { status: "unsubscribed" } : { status: "invalid-or-expired" };
    },

    /** 後台有界名單與 URL status query。 */
    async listSubscribers(params: {
      search?: string;
      status?: string;
      page?: number;
      pageSize?: number;
    }): Promise<SubscriberListPage> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      const page = clampPage(params.page);
      const pageSize = clampPageSize(params.pageSize);
      const status = normalizeSubscriberStatus(params.status);
      const trimmedSearch = params.search?.trim();
      const listParams = { search: trimmedSearch || undefined, status, page, pageSize };
      let result = await deps.listRepo.list(listParams);

      let effectivePage = page;
      const totalPages = computeTotalPages(result.total, pageSize);
      const overflowPage = resolveOverflowPage({
        itemCount: result.items.length,
        total: result.total,
        page,
        totalPages,
      });
      if (overflowPage !== null) {
        effectivePage = overflowPage;
        result = await deps.listRepo.list({ ...listParams, page: effectivePage });
      }

      return {
        items: result.items.map(toSafeListItem),
        total: result.total,
        page: effectivePage,
        pageSize,
        status,
      };
    },

    /** 只計算目前有效同意的確認訂閱者在近 7／30 天的成長。 */
    async countSubscriberGrowth(now = deps.now()) {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      return deps.listRepo.countGrowth({
        since7Days: new Date(now.getTime() - 7 * 86_400_000),
        since30Days: new Date(now.getTime() - 30 * 86_400_000),
        currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
      });
    },

    /** 一次取得所有狀態總數與目前有效同意的確認成長彙總。 */
    async countSubscriberSummary(now = deps.now()): Promise<{
      counts: SubscriberStatusCounts;
      growth: { last7Days: number; last30Days: number };
    }> {
      if (!deps.listRepo) throw new Error("listRepo is not configured for this NewsletterUseCases instance");
      const [counts, growth] = await Promise.all([
        deps.listRepo.countByStatus(),
        deps.listRepo.countGrowth({
          since7Days: new Date(now.getTime() - 7 * 86_400_000),
          since30Days: new Date(now.getTime() - 30 * 86_400_000),
          currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
        }),
      ]);
      return { counts, growth };
    },
  };
}
