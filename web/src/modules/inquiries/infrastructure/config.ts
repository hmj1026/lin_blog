/** 合作聯絡自己的環境設定；人機驗證金鑰與 Resend API key 與 Newsletter 共用。 */
import { resolveRecaptchaConfig } from "@/lib/captcha/config";
import { createRecaptchaVerifier } from "@/lib/captcha/recaptcha";
import { createCaptchaTestDoubleVerifier, isCaptchaTestDoubleEnabled } from "@/lib/captcha/test-double";
import { sendResendEmail } from "@/lib/email/resend";
import { logger } from "@/lib/logger";
import { createInMemoryRateLimiter } from "@/lib/rate-limit/in-memory-rate-limiter";
import type { RateLimiter } from "@/lib/rate-limit/types";
import type { NotificationTransport } from "../application/notification";

const DEFAULT_WINDOW_SECONDS = 600;
const DEFAULT_MAX_REQUESTS = 5;

function recaptchaConfig() {
  return resolveRecaptchaConfig({
    secretKey: process.env.RECAPTCHA_SECRET_KEY,
    siteKey: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
    allowedHostnames: process.env.RECAPTCHA_ALLOWED_HOSTNAMES,
  });
}

export const isContactCaptchaConfigured = () => recaptchaConfig() !== null;

export function contactCaptchaVerifier() {
  if (isCaptchaTestDoubleEnabled({
    NEWSLETTER_CAPTCHA_TEST_DOUBLE: process.env.NEWSLETTER_CAPTCHA_TEST_DOUBLE,
    NODE_ENV: process.env.NODE_ENV,
  })) return createCaptchaTestDoubleVerifier();
  return createRecaptchaVerifier(recaptchaConfig(), {
    failureEvent: "contact.captcha.request_failed",
    warn: (event, context) => logger.warn(event, context),
  });
}

/** 未設定時用預設值；無效值交給限流器拒絕。 */
const numberOr = (raw: string | undefined, fallback: number) => (raw?.trim() ? Number(raw) : fallback);

let rateLimiter: RateLimiter | undefined;

export function contactRateLimiter(): RateLimiter {
  rateLimiter ??= createInMemoryRateLimiter({
    routeKey: "/api/contact",
    envPrefix: "CONTACT",
    name: "ContactRateLimiter",
    windowSeconds: numberOr(process.env.CONTACT_RATE_LIMIT_WINDOW_SECONDS, DEFAULT_WINDOW_SECONDS),
    maxRequests: numberOr(process.env.CONTACT_RATE_LIMIT_MAX, DEFAULT_MAX_REQUESTS),
    replicaCount: numberOr(process.env.APP_REPLICA_COUNT, 1),
  });
  return rateLimiter;
}

/** 寄信設定不齊時回傳 null；寄件人未另設時沿用 Newsletter 的寄件人。 */
export function contactNotificationTransport(): NotificationTransport | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.CONTACT_FROM_EMAIL?.trim() || process.env.NEWSLETTER_FROM_EMAIL?.trim();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!apiKey || !from || /[\r\n]/.test(from) || !siteUrl || !/^https?:\/\//.test(siteUrl) || !URL.canParse(siteUrl)) return null;
  return {
    siteUrl,
    send: (message, options) => sendResendEmail({ apiKey, from }, message, {
      idempotencyKey: options.idempotencyKey,
      failureEvent: "contact.email.provider_failure",
      warn: (event, context) => logger.warn(event, context),
    }),
  };
}
