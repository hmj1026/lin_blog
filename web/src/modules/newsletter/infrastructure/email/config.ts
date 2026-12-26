import "server-only";
import { z } from "zod";
import { resolveEmailTransport, type EmailTransportConfig, type EmailTransportInput } from "@/lib/email/provider";
import { email as emailSchema, url } from "@/lib/validations/fields";

const siteUrlSchema = url.regex(/^https?:\/\//);

/** Newsletter 可用時的 server-only runtime 設定。 */
export type NewsletterRuntimeConfig = Readonly<{
  siteUrl: string;
  tokenSecret: string;
  privacyEmail: string;
  transport: EmailTransportConfig;
  from: string;
  replyTo: string;
}>;

/** Newsletter runtime availability；不可用結果不暴露缺少的 secret 名稱。 */
export type NewsletterRuntimeConfigResult =
  | { available: true; config: NewsletterRuntimeConfig }
  | { available: false; reason: "disabled" | "incomplete-configuration" };

/** 傳輸解析與後台診斷共用的驗證來源。 */
const runtimeSchema = z.object({
  from: z.string().trim().refine((value) => !/[\r\n]/.test(value) && emailSchema.safeParse(value.match(/<([^<>]+)>$/)?.[1] ?? value).success),
  replyTo: emailSchema,
  privacyEmail: emailSchema,
  siteUrl: siteUrlSchema,
  tokenSecret: z.string().trim().min(32),
});

/** 原始環境輸入只在 server 上解析。 */
type NewsletterConfigInput = { enabled: boolean; transport?: EmailTransportInput; from?: string; replyTo?: string; privacyEmail?: string; siteUrl?: string; tokenSecret?: string };

/** 統一去除環境設定兩端空白。 */
function parseRuntime(input: NewsletterConfigInput) {
  return runtimeSchema.safeParse(Object.fromEntries(Object.entries(input).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value])));
}

/** 管理端只收到 KEY 名稱；固定測試收件人只供 server runtime 使用。 */
export function inspectNewsletterConfiguration(input: NewsletterConfigInput & { testRecipient?: string }) {
  const names = { from: "NEWSLETTER_FROM_EMAIL", replyTo: "NEWSLETTER_REPLY_TO_EMAIL", privacyEmail: "NEWSLETTER_PRIVACY_EMAIL", siteUrl: "NEXT_PUBLIC_SITE_URL", tokenSecret: "NEWSLETTER_TOKEN_SECRET" };
  const parsed = parseRuntime(input);
  const missingKeys = [...resolveEmailTransport(input.transport ?? {}).missingKeys,
    ...parsed.success ? [] : new Set(parsed.error.issues.map((issue) => names[issue.path[0] as keyof typeof names]))];
  const recipient = emailSchema.safeParse(input.testRecipient?.trim());
  if (!recipient.success) missingKeys.push("NEWSLETTER_TEST_EMAIL");
  return { missingKeys, testRecipient: recipient.success ? recipient.data : null };
}

/** 解析 Newsletter runtime 設定；讀者服務不依賴管理者測試信箱。 */
export function resolveNewsletterRuntimeConfig(input: NewsletterConfigInput): NewsletterRuntimeConfigResult {
  if (!input.enabled) return { available: false, reason: "disabled" };
  const parsed = parseRuntime(input);
  const transport = resolveEmailTransport(input.transport ?? {}).config;
  if (!parsed.success || !transport) return { available: false, reason: "incomplete-configuration" };
  return { available: true, config: Object.freeze({ ...parsed.data, transport }) };
}
