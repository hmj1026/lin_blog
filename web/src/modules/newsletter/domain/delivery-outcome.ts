import { nextDeliveryRetry } from "./delivery-policy";

/** 外部傳輸邊界的受控結果，不攜帶 provider 原始內容。 */
export type TransactionalEmailSendResult =
  | Readonly<{ status: "sent" }>
  | Readonly<{ status: "failed"; code: "RATE_LIMITED" | "AUTHENTICATION" | "INVALID_REQUEST"; retryAfterSeconds?: number }>
  | Readonly<{ status: "unknown"; code: "TRANSPORT_ERROR" | "PROVIDER_ERROR" }>;

/** 同 key 的失敗政策：未知接受可能性不可被後續拒絕覆蓋。 */
export function determineDeliveryOutcome(job: { attempts: number; firstAttemptAt: Date | null; uncertain: boolean; quotaReservedAt: Date | null }, result: TransactionalEmailSendResult, now: Date) {
  const sent = result.status === "sent";
  const uncertain = job.uncertain || result.status === "unknown";
  const transient = result.status === "unknown" || result.status === "failed" && result.code === "RATE_LIMITED";
  const nextAttemptAt = transient ? nextDeliveryRetry({ ...job, now, retryAfterSeconds: result.status === "failed" ? result.retryAfterSeconds : undefined }) : null;
  const shouldReleaseQuota = result.status === "failed" && !uncertain;
  const status = sent ? "ACCEPTED" as const : uncertain ? "UNKNOWN" as const : nextAttemptAt ? "RETRYABLE" as const : "FAILED" as const;
  // UNKNOWN 的 attempt 可能早已被接受；以最早可能時間避免延長個資期限。
  const firstPossibleAcceptanceAt = sent
    ? job.uncertain ? job.firstAttemptAt ?? now : now
    : uncertain ? job.firstAttemptAt ?? now : null;
  const pause = result.status === "failed" && (result.code === "RATE_LIMITED" || result.code === "AUTHENTICATION")
    ? { code: result.code, until: result.code === "RATE_LIMITED" ? new Date(now.getTime() + (result.retryAfterSeconds ?? 60) * 1000) : null } : null;
  return { status, uncertain, nextAttemptAt, shouldReleaseQuota, firstPossibleAcceptanceAt, pause,
    acceptedAt: sent ? now : null, completedAt: sent || !uncertain && !nextAttemptAt ? now : null,
    errorCode: result.status === "sent" ? null : result.code, quotaReservedAt: shouldReleaseQuota ? null : job.quotaReservedAt,
  };
}
