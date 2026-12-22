import "server-only";

import { createHmac, randomBytes } from "node:crypto";

/** 每個 process 專用的不可逆 Email 日誌關聯金鑰。 */
const EMAIL_MASK_KEY = randomBytes(32);

/** 從 Host header 推導 CAPTCHA hostname context。 */
export function getNewsletterHostname(headers: Headers): string | undefined {
  return headers.get("host")?.trim() || undefined;
}

/** 產生只供單一 process 內 log 關聯的不可逆 Email mask。 */
export function maskNewsletterEmail(normalizedEmail: string): string {
  return createHmac("sha256", EMAIL_MASK_KEY).update(normalizedEmail).digest("hex").slice(0, 12);
}
