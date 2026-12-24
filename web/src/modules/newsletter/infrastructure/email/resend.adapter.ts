import "server-only";

import { sendResendEmail, type ResendConfig } from "@/lib/email/resend";
import type { TransactionalEmailSender } from "../../application/ports";
import { DELIVERY_TIMEOUT_MS } from "../../domain/delivery-policy";

/** Resend 交易信請求的逾時上限。 */
export const RESEND_SEND_TIMEOUT_MS = DELIVERY_TIMEOUT_MS;

/** Resend adapter 所需的 server-only transport 設定。 */
export type ResendEmailConfig = Required<ResendConfig>;

/** 建立 Newsletter 使用的 Resend sender。 */
export function createResendTransactionalEmailSender(
  config: ResendEmailConfig,
  deps: {
    fetch?: typeof globalThis.fetch;
    now?: () => Date;
    timeoutSignal?: (milliseconds: number) => AbortSignal;
    warn?: (event: string, context: Readonly<Record<string, string | number>>) => void;
  } = {}
): TransactionalEmailSender {
  return {
    send: (message, options) => sendResendEmail(config, message, {
      ...deps,
      idempotencyKey: options.idempotencyKey,
      timeoutMs: RESEND_SEND_TIMEOUT_MS,
      failureEvent: "newsletter.email.provider_failure",
    }),
  };
}
