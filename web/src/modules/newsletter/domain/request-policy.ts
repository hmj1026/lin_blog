/** 延後確認收集的公開聲明版本。 */
export const DEFERRED_NOTICE_VERSION = "2026-09-05-deferred-v1";
/** 延後申請預設保存上限（日）。 */
export const DEFAULT_DEFERRED_RETENTION_DAYS = 180;
/** 管理員可設定的延後申請保存下限（日）。 */
export const MIN_DEFERRED_RETENTION_DAYS = 30;
/** 管理員可設定的延後申請保存上限（日）。 */
export const MAX_DEFERRED_RETENTION_DAYS = 365;
/** 舊申請及一般線上申請的保存上限（日）。 */
export const ONLINE_RETENTION_DAYS = 30;
/** 一日毫秒數；期限以 UTC 經過時間計算。 */
export const REQUEST_DAY_MS = 86_400_000;

/** 每輪 PENDING 的絕對截止；沒有新版快照的資料維持原 30 天。 */
export function getPendingRequestDeadline(input: { requestedAt: Date; request?: { expiresAt: Date; firstAcceptedAt?: Date | null } | null }): Date {
  const original = input.request?.expiresAt ?? new Date(input.requestedAt.getTime() + ONLINE_RETENTION_DAYS * REQUEST_DAY_MS);
  return input.request?.firstAcceptedAt
    ? new Date(Math.min(original.getTime(), input.request.firstAcceptedAt.getTime() + ONLINE_RETENTION_DAYS * REQUEST_DAY_MS))
    : original;
}
