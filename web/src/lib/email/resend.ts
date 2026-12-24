/**
 * Resend REST 傳輸（原生 fetch）。只回傳固定結果代碼，不帶回 provider payload 或例外；
 * 日誌不含收件人與信件內容。
 */

export type EmailMessage = Readonly<{ to: string; subject: string; html: string; text: string }>;

export type EmailSendResult =
  | { status: "sent" }
  | { status: "failed"; code: "RATE_LIMITED"; retryAfterSeconds: number }
  | { status: "failed"; code: "AUTHENTICATION" | "INVALID_REQUEST" }
  | { status: "unknown"; code: "PROVIDER_ERROR" | "TRANSPORT_ERROR" };

export type ResendConfig = Readonly<{ apiKey: string; from: string; replyTo?: string }>;

export const RESEND_TIMEOUT_MS = 10_000;

export type ResendSendOptions = Readonly<{
  idempotencyKey: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  timeoutMs?: number;
  timeoutSignal?: (milliseconds: number) => AbortSignal;
  warn?: (event: string, context: Readonly<Record<string, string | number>>) => void;
  failureEvent?: string;
}>;

/** 解析 429 的 Retry-After（秒數或日期），無法解析時採 60 秒。 */
function retryAfterSeconds(header: string | null | undefined, now: Date): number {
  const seconds = header && /^\d+$/.test(header) ? Number(header)
    : header ? Math.ceil((Date.parse(header) - now.getTime()) / 1000) : 60;
  return Math.max(1, Number.isFinite(seconds) ? Math.min(seconds, 2_147_483_647) : 60);
}

/** 寄出一封信。 */
export async function sendResendEmail(config: ResendConfig, message: EmailMessage, options: ResendSendOptions): Promise<EmailSendResult> {
  const send = options.fetch ?? globalThis.fetch;
  const timeoutSignal = options.timeoutSignal ?? ((milliseconds: number) => AbortSignal.timeout(milliseconds));
  const warn = options.warn ?? (() => undefined);
  const failureEvent = options.failureEvent ?? "email.provider_failure";

  try {
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": options.idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: [message.to],
        reply_to: config.replyTo,
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
      signal: timeoutSignal(options.timeoutMs ?? RESEND_TIMEOUT_MS),
    });

    if (response.ok) return { status: "sent" };

    warn(failureEvent, { code: "HTTP_ERROR", status: response.status });
    if (response.status === 429) {
      const header = response.headers?.get("Retry-After");
      return { status: "failed", code: "RATE_LIMITED", retryAfterSeconds: retryAfterSeconds(header, options.now?.() ?? new Date()) };
    }
    if (response.status === 401 || response.status === 403) return { status: "failed", code: "AUTHENTICATION" };
    if (response.status >= 500) return { status: "unknown", code: "PROVIDER_ERROR" };
    return { status: "failed", code: "INVALID_REQUEST" };
  } catch {
    warn(failureEvent, { code: "NETWORK_ERROR" });
    return { status: "unknown", code: "TRANSPORT_ERROR" };
  }
}
