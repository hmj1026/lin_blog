/** 依環境變數選擇寄信服務；電子報與合作聯絡共用。 */
import { createCloudflareSender } from "./cloudflare";
import { createResendSender } from "./resend";
import type { EmailIdentity, EmailSender, EmailTransportOptions } from "./types";

export type EmailTransportConfig =
  | Readonly<{ provider: "resend"; apiKey: string }>
  | Readonly<{ provider: "cloudflare"; accountId: string; apiToken: string }>;

export type EmailTransportInput = Readonly<{
  provider?: string;
  resendApiKey?: string;
  cloudflareAccountId?: string;
  cloudflareApiToken?: string;
}>;

const PROVIDER_LABELS = { resend: "Resend", cloudflare: "Cloudflare Email Service" } as const;

export const emailTransportInput = (): EmailTransportInput => ({
  provider: process.env.EMAIL_PROVIDER,
  resendApiKey: process.env.RESEND_API_KEY,
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID,
  cloudflareApiToken: process.env.CLOUDFLARE_EMAIL_API_TOKEN,
});

/** 未指定時使用 Resend；設定不齊時只回報變數名稱，不回報內容。 */
export function resolveEmailTransport(input: EmailTransportInput): { config: EmailTransportConfig | null; missingKeys: string[] } {
  const provider = input.provider?.trim() || "resend";
  if (provider === "resend") {
    const apiKey = input.resendApiKey?.trim();
    return apiKey ? { config: { provider, apiKey }, missingKeys: [] } : { config: null, missingKeys: ["RESEND_API_KEY"] };
  }
  if (provider === "cloudflare") {
    const accountId = input.cloudflareAccountId?.trim();
    const apiToken = input.cloudflareApiToken?.trim();
    if (accountId && apiToken) return { config: { provider, accountId, apiToken }, missingKeys: [] };
    return { config: null, missingKeys: [...(accountId ? [] : ["CLOUDFLARE_ACCOUNT_ID"]), ...(apiToken ? [] : ["CLOUDFLARE_EMAIL_API_TOKEN"])] };
  }
  return { config: null, missingKeys: ["EMAIL_PROVIDER"] };
}

/** 隱私權頁揭露的服務名稱。 */
export function emailProviderLabel(input: EmailTransportInput = emailTransportInput()): string {
  return input.provider?.trim() === "cloudflare" ? PROVIDER_LABELS.cloudflare : PROVIDER_LABELS.resend;
}

export function createEmailSender(config: EmailTransportConfig, identity: EmailIdentity, options?: EmailTransportOptions): EmailSender {
  return config.provider === "cloudflare"
    ? createCloudflareSender(config, identity, options)
    : createResendSender(config, identity, options);
}
