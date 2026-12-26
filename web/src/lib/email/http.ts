import type { EmailSendResult, EmailTransportOptions } from "./types";

export const EMAIL_TIMEOUT_MS = 10_000;

/** 解析 429 的 Retry-After（秒數或日期），無法解析時採 60 秒。 */
function retryAfterSeconds(header: string | null | undefined, now: Date): number {
  const seconds = header && /^\d+$/.test(header) ? Number(header)
    : header ? Math.ceil((Date.parse(header) - now.getTime()) / 1000) : 60;
  return Math.max(1, Number.isFinite(seconds) ? Math.min(seconds, 2_147_483_647) : 60);
}

/** 送出 JSON 請求，並把 HTTP 結果轉成固定代碼；成功時由 onAccepted 判讀回應。 */
export async function postEmail(
  request: { url: string; headers: Record<string, string>; body: unknown },
  options: EmailTransportOptions,
  hooks: {
    onAccepted?: (response: Response) => Promise<EmailSendResult>;
    /** 從錯誤回應取出可寫入日誌的數字代碼。 */
    readErrorCode?: (response: Response) => Promise<number | undefined>;
  } = {}
): Promise<EmailSendResult> {
  const send = options.fetch ?? globalThis.fetch;
  const timeoutSignal = options.timeoutSignal ?? ((milliseconds: number) => AbortSignal.timeout(milliseconds));
  const warn = options.warn ?? (() => undefined);
  const failureEvent = options.failureEvent ?? "email.provider_failure";

  try {
    const response = await send(request.url, {
      method: "POST",
      headers: { ...request.headers, "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
      signal: timeoutSignal(options.timeoutMs ?? EMAIL_TIMEOUT_MS),
    });

    if (response.ok) return hooks.onAccepted ? await hooks.onAccepted(response) : { status: "sent" };

    const providerCode = await hooks.readErrorCode?.(response);
    warn(failureEvent, { code: "HTTP_ERROR", status: response.status, ...(providerCode === undefined ? {} : { providerCode }) });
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
