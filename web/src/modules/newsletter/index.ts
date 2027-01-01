import { createNewsletterBackfillBatch } from "./application/backfill-batch";
import { newsletterBackfillBatchRepositoryPrisma } from "./infrastructure/prisma/backfill-batch.repository.prisma";
import { createNewsletterBackfillPreview } from "./application/backfill-preview";
import { newsletterBackfillRepositoryPrisma } from "./infrastructure/prisma/backfill.repository.prisma";
import { createNewsletterRecovery } from "./application/recovery";
import type { TransactionalEmailMessage } from "./application/ports";
/**
 * Newsletter 模組 DI 組合根。
 *
 * 比照 `postsUseCases`/`siteSettingsUseCases` 的組成模式，將 Prisma
 * repository、credential、reCAPTCHA、rate limiter 與寄信服務注入
 * `createNewsletterUseCases` 組成單例，供 API route / Server Component 使用。
 *
 * Rate limiter 延後初始化並跨請求共用；設定錯誤於 acquisition 操作時
 * fail fast，不阻擋訂閱查詢及 maintenance。
 */
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createEmailSender, emailTransportInput } from "@/lib/email/provider";
import { logger } from "@/lib/logger";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { siteSettingsUseCases } from "@/modules/site-settings";
import {
  createNewsletterUseCases,
} from "./application/use-cases";
import { newsletterSubscriptionWriteRepositoryPrisma } from "./infrastructure/prisma/newsletter-subscription-write.repository.prisma";
import { newsletterSubscriptionExportRepositoryPrisma, newsletterSubscriptionListRepositoryPrisma } from "./infrastructure/prisma/newsletter-subscription-list.repository.prisma";
import { newsletterSubscriptionErasureRepositoryPrisma } from "./infrastructure/prisma/newsletter-subscription-erasure.repository.prisma";
import { createSubscriptionExport } from "./application/subscription-export";
import { createSubscriptionErasure } from "./application/subscription-erasure";
import { newsletterSubscriptionRetentionRepositoryPrisma } from "./infrastructure/prisma/newsletter-subscription-retention.repository.prisma";
import { createRecaptchaVerifier } from "./infrastructure/captcha/recaptcha.adapter";
import { resolveRecaptchaConfig } from "./infrastructure/captcha/config";
import { createCaptchaTestDoubleVerifier, isCaptchaTestDoubleEnabled } from "./infrastructure/captcha/test-double";
import { createInMemoryNewsletterRateLimiter } from "./infrastructure/rate-limit/in-memory-rate-limiter";
import { resolveNewsletterRateLimiterConfigFromEnv } from "./infrastructure/rate-limit/config";
import { createNewsletterCredentialService } from "./infrastructure/credentials/newsletter-credential";
import { inspectNewsletterConfiguration, resolveNewsletterRuntimeConfig } from "./infrastructure/email/config";
import { createNewsletterAdministration } from "./application/administration";
import { createNewsletterDispatcher } from "./application/dispatch";
import { DELIVERY_TIMEOUT_MS } from "./domain/delivery-policy";
import { renderNewsletterTransactionalEmail, renderNewsletterTestEmail } from "./application/email-templates";
import { newsletterDeliveryRepositoryPrisma } from "./infrastructure/prisma/delivery.repository.prisma";

/** 只在公開 acquisition 需要時讀取 CAPTCHA 設定。 */
function getRecaptchaConfig() {
  return resolveRecaptchaConfig({
    secretKey: process.env.RECAPTCHA_SECRET_KEY,
    siteKey: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
    allowedHostnames: process.env.RECAPTCHA_ALLOWED_HOSTNAMES,
  });
}

/** 成功初始化後跨請求共用限流額度，設定錯誤只影響需要限流的操作。 */
let rateLimiter: ReturnType<typeof createInMemoryNewsletterRateLimiter> | undefined;

/** 延後解析 acquisition 設定，不讓只讀匯入依賴限流器。 */
function getRateLimiter() {
  rateLimiter ??= createInMemoryNewsletterRateLimiter(resolveNewsletterRateLimiterConfigFromEnv({
    windowSecondsRaw: process.env.NEWSLETTER_RATE_LIMIT_WINDOW_SECONDS,
    maxRequestsRaw: process.env.NEWSLETTER_RATE_LIMIT_MAX,
    replicaCountRaw: process.env.APP_REPLICA_COUNT,
    sourceHashSecretRaw: process.env.NEWSLETTER_SOURCE_HASH_SECRET,
  }));
  return rateLimiter;
}

/**
 * 可控 CAPTCHA 測試替身（僅供 Playwright E2E，tasks.md 9.5）：只有
 * `NEWSLETTER_CAPTCHA_TEST_DOUBLE === "1"` 且非 production NODE_ENV 時，才以
 * 確定性假 verifier 取代 Google reCAPTCHA adapter；production 一律忽略此旗標、
 * fail closed 回退真正的 verifier（見 `./infrastructure/captcha/test-double.ts`）。
 * 兩個環境變數只應出現在 `playwright.dev.config.ts` 的 `webServer.env`，不得寫入
 * `.env` 檔案。
 */
/** 延後建立 verifier，不影響只讀及 maintenance。 */
function getCaptchaVerifier() {
  return isCaptchaTestDoubleEnabled({
  NEWSLETTER_CAPTCHA_TEST_DOUBLE: process.env.NEWSLETTER_CAPTCHA_TEST_DOUBLE,
  NODE_ENV: process.env.NODE_ENV,
})
  ? createCaptchaTestDoubleVerifier()
  : createRecaptchaVerifier(getRecaptchaConfig(), { warn: (event, context) => logger.warn(event, context) });
}

/** 原始寄信設定只存在 server 組合根，解析與診斷共用。 */
function productionNewsletterInput() {
  return { enabled: true, transport: emailTransportInput(), from: process.env.NEWSLETTER_FROM_EMAIL,
    replyTo: process.env.NEWSLETTER_REPLY_TO_EMAIL, privacyEmail: process.env.NEWSLETTER_PRIVACY_EMAIL,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL, tokenSecret: process.env.NEWSLETTER_TOKEN_SECRET,
    testRecipient: process.env.NEWSLETTER_TEST_EMAIL,
  };
}

/** 解析目前 process 的正式 Newsletter 設定；寄信服務由 EMAIL_PROVIDER 決定。 */
function resolveProductionNewsletterConfig(enabled: boolean) {
  return resolveNewsletterRuntimeConfig({ ...productionNewsletterInput(), enabled });
}

/** 解析目前站台開關與正式 Email 設定，不暴露任何 server-only 值。 */
async function resolveCurrentAcquisitionRuntime() {
  const settings = await siteSettingsUseCases.getNewsletterSettings();
  return {
    collectionEnabled: settings.showNewsletter,
    retentionDays: settings.newsletterRetentionDays,
    email: resolveProductionNewsletterConfig(settings.newsletterEmailEnabled),
  };
}

/** 判斷公開狀態所需的設定；由 server query 層讀取後傳入，讓同一 request 共用一次讀取。 */
type NewsletterPublicSettings = Readonly<{
  showNewsletter: boolean;
  newsletterEmailEnabled: boolean;
  newsletterRetentionDays: number;
}>;

/** 公開收集狀態與保存天數來自同一份設定；可收集時另區分即時寄信與延後確認。 */
export function getNewsletterAcquisitionState(settings: NewsletterPublicSettings): { state: "hidden" | "available" | "deferred" | "unavailable"; retentionDays: number } {
  const retentionDays = settings.newsletterRetentionDays;
  if (!settings.showNewsletter) return { state: "hidden", retentionDays };
  if (!getRecaptchaConfig()) return { state: "unavailable", retentionDays };
  const email = resolveProductionNewsletterConfig(settings.newsletterEmailEnabled);
  return { state: email.available ? "available" : "deferred", retentionDays };
}

/** 新管理信申請需要寄信就緒；有效既有憑證不依賴此狀態。 */
export function getNewsletterManagementState(settings: NewsletterPublicSettings): "hidden" | "available" | "unavailable" {
  const { state } = getNewsletterAcquisitionState(settings);
  return state === "deferred" ? "unavailable" : state;
}

const credentialService = createNewsletterCredentialService({
  secret: process.env.NEWSLETTER_TOKEN_SECRET ?? "",
  now: () => new Date(),
});

export const newsletterUseCases = createNewsletterUseCases({
  writeRepo: newsletterSubscriptionWriteRepositoryPrisma,
  listRepo: newsletterSubscriptionListRepositoryPrisma,
  retentionRepo: newsletterSubscriptionRetentionRepositoryPrisma,
  isDeliveryReady: async () => (await resolveCurrentAcquisitionRuntime()).email.available,
  captchaVerifier: { verify: (token, context) => getCaptchaVerifier().verify(token, context) },
  rateLimiter: { check: (sourceKey) => getRateLimiter().check(sourceKey) },
  credentialService,
  now: () => new Date(),
  createId: randomUUID,
  async getAcquisitionConfig() {
    const runtime = await resolveCurrentAcquisitionRuntime();
    if (!runtime.collectionEnabled) return null;
    return {
      deferredRetentionDays: runtime.retentionDays,
      delivery: runtime.email.available
        ? { siteUrl: runtime.email.config.siteUrl, privacyEmail: runtime.email.config.privacyEmail }
        : null,
    };
  },
});

/** 後台匯出目前篩選的名單。 */
export const newsletterExport = createSubscriptionExport({ repo: newsletterSubscriptionExportRepositoryPrisma });

/** 依當事人要求永久刪除訂閱者個資；後台唯一的刪除入口。 */
export const newsletterErasure = createSubscriptionErasure({ repo: newsletterSubscriptionErasureRepositoryPrisma });

/** 寄送依賴按需建立，設定與模板內容指紋只存雜湊，不暴露秘密。 */
async function getDeliveryRuntime() {
  const settings = await siteSettingsUseCases.getDefault();
  return settings && buildDeliveryRuntime(settings);
}

/** 由呼叫端已讀取的設定組成寄送依賴，避免同一操作重複查詢設定。 */
function buildDeliveryRuntime(settings: { newsletterEmailEnabled: boolean; siteName?: string | null }) {
  const runtime = resolveProductionNewsletterConfig(settings.newsletterEmailEnabled);
  if (!runtime.available) return null;
  // 指紋只反映設定與範本文字：固定名稱，後台改名才不會取消重試或暫停批次
  const fingerprintName = "Lin Blog";
  const templates = (["confirmation", "management"] as const).map((purpose) => renderNewsletterTransactionalEmail({
    purpose, siteName: fingerprintName, to: "fingerprint@example.test", actionUrl: "https://example.test/#fingerprint", privacyEmail: "privacy@example.test",
  }));
  const diagnostics = inspectNewsletterConfiguration(productionNewsletterInput());
  return {
    testRecipient: diagnostics.testRecipient ?? undefined,
    fingerprint: createHash("sha256").update(JSON.stringify({ config: runtime.config, testRecipient: diagnostics.testRecipient, templates, testTemplate: renderNewsletterTestEmail("fingerprint@example.test", fingerprintName) })).digest("hex"),
    context: { siteName: siteDisplayName(settings.siteName), siteUrl: runtime.config.siteUrl, privacyEmail: runtime.config.privacyEmail },
    credentialService,
    sender: createEmailSender(runtime.config.transport, runtime.config, {
      timeoutMs: DELIVERY_TIMEOUT_MS,
      failureEvent: "newsletter.email.provider_failure",
      warn: (event, context) => logger.warn(event, context),
    }),
  };
}

/** 同 payload 比對由 worker 與手動操作共用。 */
function hashDeliveryPayload(message: TransactionalEmailMessage) {
  return createHash("sha256").update(JSON.stringify(message)).digest("hex");
}

/** 即時服務信與後續批次共用的持久化 dispatcher。 */
export const newsletterDeliveryUseCases = createNewsletterDispatcher({
  repo: newsletterDeliveryRepositoryPrisma, now: () => new Date(), createId: randomUUID,
  sleep: async (milliseconds) => { await delay(milliseconds); },
  getRuntime: getDeliveryRuntime,
  hashPayload: hashDeliveryPayload,
  warn: (event, context) => logger.warn(event, context),
});

/** 管理者測試與準備狀態，不將原始配置交給 UI。 */
export const newsletterAdministration = createNewsletterAdministration({
  repo: newsletterDeliveryRepositoryPrisma, now: () => new Date(), createId: randomUUID,
  async getConfiguration() {
    const settings = await siteSettingsUseCases.getNewsletterSettings();
    const diagnostics = inspectNewsletterConfiguration(productionNewsletterInput());
    return { emailEnabled: settings.newsletterEmailEnabled, missingKeys: diagnostics.missingKeys, fingerprint: buildDeliveryRuntime(settings)?.fingerprint ?? null };
  },
});
export { NewsletterConfigurationUnavailable } from "./application/administration";
/** 後台判斷能否寄信的狀態：設定、額度與最近一次測試結果。 */
export type NewsletterAdministrationStatus = Awaited<ReturnType<typeof newsletterAdministration.getStatus>>;

/** 只保存預覽快照，不建立可執行寄送工作。 */
export const newsletterBackfillPreview = createNewsletterBackfillPreview({
  repo: newsletterBackfillRepositoryPrisma, now: () => new Date(), createId: randomUUID, getReadiness: newsletterAdministration.getStatus,
});
export { NewsletterPreviewExpired } from "./application/backfill-preview";
/** 後台顯示的補寄預覽；只含統計，不含收件人。 */
export type NewsletterBackfillPreviewResult = Awaited<ReturnType<typeof newsletterBackfillPreview.create>>;

/** 手動批次共用原工作表，沒有獨立 sender。 */
export const newsletterBackfillBatch = createNewsletterBackfillBatch({
  repo: newsletterBackfillBatchRepositoryPrisma, now: () => new Date(), createId: randomUUID, authorize: newsletterAdministration.authorizeBatch,
});
export { NewsletterBatchConflict } from "./application/backfill-batch";
export type { BackfillBatchResult, BackfillBatchAction } from "./application/backfill-batch";

/** 安全重試只排程原工作；核對結案不改訂閱關係。 */
export const newsletterRecovery = createNewsletterRecovery({
  repo: newsletterDeliveryRepositoryPrisma, now: () => new Date(), getRuntime: getDeliveryRuntime, hashPayload: hashDeliveryPayload,
});
export { NewsletterRecoveryConflict } from "./application/recovery";
/** 後台需要處理的寄送工作，以及是否可以安全重試。 */
export type NewsletterRecoveryItem = Awaited<ReturnType<typeof newsletterRecovery.list>>[number];

export { createNewsletterUseCases } from "./application/use-cases";
export type {
  ConfirmSubscriptionResult,
  NewsletterRequestResult,
  NewsletterUseCases,
  UnsubscribeResult,
} from "./application/use-cases";
export type {
  CaptchaVerifier,
  CaptchaVerifyResult,
  CaptchaFailureReason,
  NewsletterRateLimiter,
  RateLimitCheckResult,
  NewsletterSubscriptionMutation,
  NewsletterSubscriptionListItem,
  NewsletterSubscriptionListPage,
  NewsletterSubscriptionListRepository,
  NewsletterSubscriptionListResult,
  NewsletterSubscriptionRetentionRepository,
  NewsletterSubscriptionRecord,
  NewsletterSubscriptionStatusCounts,
  NewsletterSubscriptionWriteRepository,
  TransactionalEmailMessage,
  TransactionalEmailSender,
  TransactionalEmailSendResult,
} from "./application/ports";
export * from "./domain";
export {
  getNewsletterHostname,
  maskNewsletterEmail,
} from "./infrastructure/http/public-request";
