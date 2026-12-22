import "server-only";

import type { TransactionalEmailSender } from "../../application/ports";
import { DELIVERY_TIMEOUT_MS } from "../../domain/delivery-policy";

/** Resend 交易信請求的逾時上限。 */
export const RESEND_SEND_TIMEOUT_MS = DELIVERY_TIMEOUT_MS;

/** Resend adapter 所需的 server-only transport 設定。 */
export type ResendEmailConfig = Readonly<{
  apiKey: string;
  from: string;
  replyTo: string;
}>;

/** 建立原生 fetch 的 Resend REST adapter。 */
export function createResendTransactionalEmailSender(
  config: ResendEmailConfig,
  deps: {
    fetch?: typeof globalThis.fetch;
    now?: () => Date;
    timeoutSignal?: (milliseconds: number) => AbortSignal;
    warn?: (event: string, context: Readonly<Record<string, string | number>>) => void;
  } = {}
): TransactionalEmailSender {
  const fetch = deps.fetch ?? globalThis.fetch;
  const timeoutSignal = deps.timeoutSignal ?? ((milliseconds: number) => AbortSignal.timeout(milliseconds));
  const warn = deps.warn ?? (() => undefined);

  return {
    async send(message, options) {
      try {
        const response = await fetch("https://api.resend.com/emails", {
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
          signal: timeoutSignal(RESEND_SEND_TIMEOUT_MS),
        });

        if (!response.ok) {
          warn("newsletter.email.provider_failure", { code: "HTTP_ERROR", status: response.status });
          if (response.status === 429) {
            const retryAfter = response.headers?.get("Retry-After");
            const seconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter)
              : retryAfter ? Math.ceil((Date.parse(retryAfter) - (deps.now?.() ?? new Date()).getTime()) / 1000) : 60;
            return { status: "failed", code: "RATE_LIMITED", retryAfterSeconds: Math.max(1, Number.isFinite(seconds) ? Math.min(seconds, 2_147_483_647) : 60) };
          }
          if (response.status === 401 || response.status === 403) return { status: "failed", code: "AUTHENTICATION" };
          if (response.status >= 500) return { status: "unknown", code: "PROVIDER_ERROR" };
          return { status: "failed", code: "INVALID_REQUEST" };
        }
        return { status: "sent" };
      } catch {
        warn("newsletter.email.provider_failure", { code: "NETWORK_ERROR" });
        return { status: "unknown", code: "TRANSPORT_ERROR" };
      }
    },
  };
}
