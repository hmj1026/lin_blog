import "server-only";
import { z } from "zod";

const emailSchema = z.string().email();
const siteUrlSchema = z.string().url().regex(/^https?:\/\//);

/** Newsletter 可用時的 server-only runtime 設定。 */
export type NewsletterRuntimeConfig = Readonly<{
  provider: "resend";
  siteUrl: string;
  tokenSecret: string;
  privacyEmail: string;
  resend: Readonly<{ apiKey: string; from: string; replyTo: string }>;
}>;

/** Newsletter runtime availability；不可用結果不暴露缺少的 secret 名稱。 */
export type NewsletterRuntimeConfigResult =
  | { available: true; config: NewsletterRuntimeConfig }
  | { available: false; reason: "disabled" | "incomplete-configuration" };

/** 解析 Newsletter runtime 設定；功能開啟但設定不完整時 fail closed。 */
export function resolveNewsletterRuntimeConfig(input: {
  enabled: boolean;
  resendApiKey?: string;
  from?: string;
  replyTo?: string;
  privacyEmail?: string;
  siteUrl?: string;
  tokenSecret?: string;
}): NewsletterRuntimeConfigResult {
  if (!input.enabled) return { available: false, reason: "disabled" };

  const resendApiKey = input.resendApiKey?.trim();
  const from = input.from?.trim();
  const replyTo = input.replyTo?.trim();
  const privacyEmail = input.privacyEmail?.trim();
  const siteUrl = input.siteUrl?.trim();
  const tokenSecret = input.tokenSecret?.trim();
  if (
    !resendApiKey ||
    !from ||
    !replyTo ||
    !privacyEmail ||
    !siteUrl ||
    !tokenSecret ||
    tokenSecret.length < 32 ||
    !emailSchema.safeParse(replyTo).success ||
    !emailSchema.safeParse(privacyEmail).success ||
    !emailSchema.safeParse(from?.match(/<([^<>]+)>$/)?.[1] ?? from).success ||
    /[\r\n]/.test(from ?? "") ||
    !siteUrlSchema.safeParse(siteUrl).success
  ) {
    return { available: false, reason: "incomplete-configuration" };
  }

  return {
    available: true,
    config: Object.freeze({
      provider: "resend",
      siteUrl,
      tokenSecret,
      privacyEmail,
      resend: Object.freeze({ apiKey: resendApiKey, from, replyTo }),
    }),
  };
}
