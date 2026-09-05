/**
 * Newsletter 模組 DI 組合根。
 *
 * 比照 `postsUseCases`/`siteSettingsUseCases` 的組成模式，將 Prisma
 * repository、credential、reCAPTCHA、rate limiter 與 Resend adapter 注入
 * `createNewsletterUseCases` 組成單例，供 API route / Server Component 使用。
 *
 * Rate limiter 建構子在設定無效或 `APP_REPLICA_COUNT > 1` 時會 fail fast
 * （見 `in-memory-rate-limiter.ts`）。預設環境變數皆有合理預設值，
 * 因此模組載入本身不會因缺少環境變數而拋出例外；只有明確設定錯誤的
 * 值（例如非正整數）才會在載入時失敗，這是刻意的 fail-fast 行為。
 */
import "server-only";

import { randomUUID } from "node:crypto";
import { logger } from "@/lib/logger";
import { siteSettingsUseCases } from "@/modules/site-settings";
import {
  createNewsletterUseCases,
  type NewsletterDeliveryCommand,
} from "./application/use-cases";
import { subscriberWriteRepositoryPrisma } from "./infrastructure/prisma/subscriber-write.repository.prisma";
import { subscriberListRepositoryPrisma } from "./infrastructure/prisma/subscriber-list.repository.prisma";
import { subscriberRetentionRepositoryPrisma } from "./infrastructure/prisma/subscriber-retention.repository.prisma";
import { createRecaptchaVerifier } from "./infrastructure/captcha/recaptcha.adapter";
import { resolveRecaptchaConfig } from "./infrastructure/captcha/config";
import { createCaptchaTestDoubleVerifier, isCaptchaTestDoubleEnabled } from "./infrastructure/captcha/test-double";
import { createInMemoryNewsletterRateLimiter } from "./infrastructure/rate-limit/in-memory-rate-limiter";
import { resolveNewsletterRateLimiterConfigFromEnv } from "./infrastructure/rate-limit/config";
import { createNewsletterCredentialService } from "./infrastructure/credentials/newsletter-credential";
import { resolveNewsletterRuntimeConfig } from "./infrastructure/email/config";
import { createResendTransactionalEmailSender } from "./infrastructure/email/resend.adapter";

const recaptchaConfig = resolveRecaptchaConfig({
  secretKey: process.env.RECAPTCHA_SECRET_KEY,
  siteKey: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
  allowedHostnames: process.env.RECAPTCHA_ALLOWED_HOSTNAMES,
});

const rateLimiterConfig = resolveNewsletterRateLimiterConfigFromEnv({
  windowSecondsRaw: process.env.NEWSLETTER_RATE_LIMIT_WINDOW_SECONDS,
  maxRequestsRaw: process.env.NEWSLETTER_RATE_LIMIT_MAX,
  replicaCountRaw: process.env.APP_REPLICA_COUNT,
  sourceHashSecretRaw: process.env.NEWSLETTER_SOURCE_HASH_SECRET,
});

/**
 * 可控 CAPTCHA 測試替身（僅供 Playwright E2E，tasks.md 9.5）：只有
 * `NEWSLETTER_CAPTCHA_TEST_DOUBLE === "1"` 且非 production NODE_ENV 時，才以
 * 確定性假 verifier 取代 Google reCAPTCHA adapter；production 一律忽略此旗標、
 * fail closed 回退真正的 verifier（見 `./infrastructure/captcha/test-double.ts`）。
 * 兩個環境變數只應出現在 `playwright.config.ts` 的 `webServer.env`，不得寫入
 * `.env` 檔案。
 */
const captchaVerifier = isCaptchaTestDoubleEnabled({
  NEWSLETTER_CAPTCHA_TEST_DOUBLE: process.env.NEWSLETTER_CAPTCHA_TEST_DOUBLE,
  NODE_ENV: process.env.NODE_ENV,
})
  ? createCaptchaTestDoubleVerifier()
  : createRecaptchaVerifier(recaptchaConfig);

/** 解析目前 process 的正式 Newsletter 設定；provider 固定為 Resend。 */
function resolveProductionNewsletterConfig(enabled: boolean) {
  return resolveNewsletterRuntimeConfig({
    enabled,
    resendApiKey: process.env.RESEND_API_KEY,
    from: process.env.NEWSLETTER_FROM_EMAIL,
    replyTo: process.env.NEWSLETTER_REPLY_TO_EMAIL,
    privacyEmail: process.env.NEWSLETTER_PRIVACY_EMAIL,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
    tokenSecret: process.env.NEWSLETTER_TOKEN_SECRET,
  });
}

/** 解析目前站台開關與正式 Email 設定，不暴露任何 server-only 值。 */
async function resolveCurrentAcquisitionRuntime() {
  const settings = await siteSettingsUseCases.getDefault();
  return resolveProductionNewsletterConfig(settings?.showNewsletter === true);
}

/** 公開 placement 可使用的三態；關閉時隱藏，開啟但設定缺漏時顯示 unavailable。 */
export async function getNewsletterAcquisitionState(): Promise<"hidden" | "available" | "unavailable"> {
  const runtime = await resolveCurrentAcquisitionRuntime();
  if (!runtime.available) return runtime.reason === "disabled" ? "hidden" : "unavailable";
  return recaptchaConfig ? "available" : "unavailable";
}

const credentialService = createNewsletterCredentialService({
  secret: process.env.NEWSLETTER_TOKEN_SECRET ?? "",
  now: () => new Date(),
});

export const newsletterUseCases = createNewsletterUseCases({
  writeRepo: subscriberWriteRepositoryPrisma,
  listRepo: subscriberListRepositoryPrisma,
  retentionRepo: subscriberRetentionRepositoryPrisma,
  captchaVerifier,
  rateLimiter: createInMemoryNewsletterRateLimiter(rateLimiterConfig),
  credentialService,
  now: () => new Date(),
  createId: randomUUID,
  async getAcquisitionConfig() {
    const runtime = await resolveCurrentAcquisitionRuntime();
    return runtime.available
      ? { siteUrl: runtime.config.siteUrl, privacyEmail: runtime.config.privacyEmail }
      : null;
  },
});

/**
 * 以唯一正式 Resend adapter 執行回應後寄信；只記錄固定事件與用途，
 * 不記錄收件者、token、信件內容或 provider payload。
 */
export async function sendNewsletterDelivery(command: NewsletterDeliveryCommand): Promise<void> {
  logger.info("newsletter.email.send_attempt", { purpose: command.purpose });
  const runtime = resolveProductionNewsletterConfig(true);
  if (!runtime.available) {
    logger.warn("newsletter.email.send_failure", {
      purpose: command.purpose,
      code: "CONFIGURATION_UNAVAILABLE",
    });
    return;
  }

  const sender = createResendTransactionalEmailSender(runtime.config.resend, {
    warn: (_event, context) => logger.warn("newsletter.email.provider_failure", context),
  });
  const result = await sender.send(command.message);
  if (result.status === "sent") {
    logger.info("newsletter.email.send_success", { purpose: command.purpose });
  } else {
    logger.warn("newsletter.email.send_failure", { purpose: command.purpose, code: "SEND_FAILED" });
  }
}

export { createNewsletterUseCases } from "./application/use-cases";
export type {
  ConfirmSubscriptionResult,
  NewsletterDeliveryCommand,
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
  SubscriberListItem,
  SubscriberListPage,
  SubscriberListRepository,
  SubscriberListResult,
  SubscriberRetentionRepository,
  SubscriberRecord,
  SubscriberStatusCounts,
  SubscriberWriteRepository,
  TransactionalEmailMessage,
  TransactionalEmailSender,
  TransactionalEmailSendResult,
} from "./application/ports";
export {
  validateSubscriberInput,
  validateOptionalSubscriberName,
  canTransitionSubscriberStatus,
  isSubscriberDeliverable,
  normalizeSubscriberEmail,
  normalizeSubscriberStatus,
  MAX_SUBSCRIBER_NAME_LENGTH,
  MAX_SUBSCRIBER_EMAIL_LENGTH,
  NEWSLETTER_CONSENT_NOTICE_VERSION,
} from "./domain";
export type {
  ValidatedSubscriberInput,
  SubscriberFieldErrors,
  SubscriberValidationResult,
  OptionalSubscriberNameValidationResult,
  SubscriberLifecycle,
  SubscriberStatus,
} from "./domain";
export {
  CONFIRMATION_CREDENTIAL_TTL_MS,
  MANAGEMENT_CREDENTIAL_TTL_MS,
  CREDENTIAL_DELIVERY_COOLDOWN_MS,
  createNewsletterCredentialService,
  hashNewsletterCredentialToken,
} from "./infrastructure/credentials/newsletter-credential";
export type {
  NewsletterCredential,
  NewsletterCredentialPurpose,
  PreparedCredentialDelivery,
} from "./infrastructure/credentials/newsletter-credential";
export {
  getNewsletterClientSource,
  getNewsletterHostname,
  maskNewsletterEmail,
} from "./infrastructure/http/public-request";
