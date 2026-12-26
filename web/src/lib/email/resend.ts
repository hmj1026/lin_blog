import { postEmail } from "./http";
import type { EmailIdentity, EmailSender, EmailTransportOptions } from "./types";

/** Resend REST；以 Idempotency-Key 排除重複寄送。 */
export function createResendSender(config: { apiKey: string }, identity: EmailIdentity, options: EmailTransportOptions = {}): EmailSender {
  return {
    idempotent: true,
    send: (message, { idempotencyKey }) => postEmail({
      url: "https://api.resend.com/emails",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Idempotency-Key": idempotencyKey },
      body: {
        from: identity.from,
        to: [message.to],
        reply_to: identity.replyTo,
        subject: message.subject,
        html: message.html,
        text: message.text,
      },
    }, options),
  };
}
