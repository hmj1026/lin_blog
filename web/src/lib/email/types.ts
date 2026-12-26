/** 寄信服務的共用介面。結果只有固定代碼，不帶回服務商的回應內容或例外。 */

export type EmailMessage = Readonly<{ to: string; subject: string; html: string; text: string }>;

/** `unknown` 代表信件可能已被接受，不可當成失敗處理。 */
export type EmailSendResult =
  | { status: "sent" }
  | { status: "failed"; code: "RATE_LIMITED"; retryAfterSeconds: number }
  | { status: "failed"; code: "AUTHENTICATION" | "INVALID_REQUEST" }
  | { status: "unknown"; code: "PROVIDER_ERROR" | "TRANSPORT_ERROR" };

export type EmailIdentity = Readonly<{ from: string; replyTo?: string }>;

export type EmailTransportOptions = Readonly<{
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  timeoutMs?: number;
  timeoutSignal?: (milliseconds: number) => AbortSignal;
  /** 不得包含收件人、信件內容或金鑰。 */
  warn?: (event: string, context: Readonly<Record<string, string | number>>) => void;
  failureEvent?: string;
}>;

export interface EmailSender {
  /** 服務商會以同一個識別碼排除重複寄送；為 false 時，結果不明的信不可自動重試。 */
  readonly idempotent: boolean;
  send(message: EmailMessage, options: { idempotencyKey: string }): Promise<EmailSendResult>;
}
