import "server-only";

import { createHmac, randomBytes } from "node:crypto";

/** 每個 process 專用的不可逆 Email 日誌關聯金鑰。 */
const EMAIL_MASK_KEY = randomBytes(32);

/**
 * 從 nginx 設定的 header 推導 rate-limit source key。
 * 原始值只傳入 limiter，不得寫入 log 或 persistence。
 */
export function getNewsletterClientSource(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const lastSegment = forwardedFor
      .split(",")
      .map((segment) => segment.trim())
      .filter(Boolean)
      .pop();
    if (lastSegment) return lastSegment;
  }
  return "unknown";
}

/** 從 Host header 推導 CAPTCHA hostname context。 */
export function getNewsletterHostname(headers: Headers): string | undefined {
  return headers.get("host")?.trim() || undefined;
}

/** 產生只供單一 process 內 log 關聯的不可逆 Email mask。 */
export function maskNewsletterEmail(normalizedEmail: string): string {
  return createHmac("sha256", EMAIL_MASK_KEY).update(normalizedEmail).digest("hex").slice(0, 12);
}
