import { postEmail } from "./http";
import type { EmailIdentity, EmailSender, EmailSendResult, EmailTransportOptions } from "./types";

/** 顯示名稱需與地址分開傳送。 */
function parseAddress(value: string) {
  const match = value.match(/^(.*)<([^<>]+)>$/);
  const name = match?.[1].trim().replace(/^"(.*)"$/, "$1");
  return match ? { address: match[2].trim(), ...(name ? { name } : {}) } : value;
}

/** HTTP 200 代表已接受；只有收件人被退信或列入停寄名單時才算失敗。 */
async function readResult(response: Response): Promise<EmailSendResult> {
  const body = await response.json().catch(() => null) as { result?: { permanent_bounces?: unknown[]; suppressed_recipients?: unknown[] } } | null;
  const rejected = body?.result?.permanent_bounces?.length || body?.result?.suppressed_recipients?.length;
  return rejected ? { status: "failed", code: "INVALID_REQUEST" } : { status: "sent" };
}

/** 例如 10208 代表方案只允許寄給已驗證的地址。 */
async function readErrorCode(response: Response): Promise<number | undefined> {
  const body = await response.json().catch(() => null) as { errors?: Array<{ code?: unknown }> } | null;
  const code = body?.errors?.[0]?.code;
  return typeof code === "number" ? code : undefined;
}

/** Cloudflare Email Sending REST；沒有防止重複寄送的識別碼。 */
export function createCloudflareSender(config: { accountId: string; apiToken: string }, identity: EmailIdentity, options: EmailTransportOptions = {}): EmailSender {
  return {
    idempotent: false,
    send: (message) => postEmail({
      url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/email/sending/send`,
      headers: { Authorization: `Bearer ${config.apiToken}` },
      body: {
        from: parseAddress(identity.from),
        to: message.to,
        reply_to: identity.replyTo,
        subject: message.subject,
        html: message.html,
        text: message.text,
      },
    }, options, { onAccepted: readResult, readErrorCode }),
  };
}
