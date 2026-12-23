import { DEFERRED_NOTICE_VERSION, getPendingRequestDeadline, MIN_DEFERRED_RETENTION_DAYS, MAX_DEFERRED_RETENTION_DAYS } from "./request-policy";

/** 伺服器生成的預覽規則版本及期限。 */
export const BACKFILL_PREVIEW_VERSION = "deferred-confirmation-v1";
/** 可補寄的條件；資格判斷與後台顯示的篩選說明共用。 */
export const BACKFILL_FILTERS = { status: "PENDING", source: "DEFERRED", noticeVersion: DEFERRED_NOTICE_VERSION, minimumRemainingHours: 24 } as const;
/** 24 小時門檻與畫面篩選聲明共用同一數值。 */
export const BACKFILL_MINIMUM_REMAINING_MS = BACKFILL_FILTERS.minimumRemainingHours * 60 * 60 * 1000;
/** 預覽的有效時間；過期後須重新預覽才能開始批次。 */
export const BACKFILL_PREVIEW_TTL_MS = 30 * 60 * 1000;
/** 補寄資格的所有分類；每筆訂閱關係只屬於其中一類。 */
export const BACKFILL_CATEGORIES = ["ELIGIBLE", "PROCESSED", "INACTIVE", "EXPIRED", "INSUFFICIENT_TIME", "LEGACY"] as const;
/** 單筆訂閱關係的補寄資格。 */
export type BackfillCategory = typeof BACKFILL_CATEGORIES[number];
/** 各補寄資格的筆數。 */
export type BackfillCounts = Record<BackfillCategory, number>;

/** 判斷資格只需輪次政策與工作證據，不讀取 Email 或憑證。 */
export type BackfillCandidate = {
  subscriptionId: string; requestId: string | null; status: string; requestedAt: Date;
  retentionDays: number | null; source: string | null; noticeVersion: string | null; expiresAt: Date | null; firstAcceptedAt: Date | null;
  initialDeliveryId?: string | null; hasPendingWork: boolean;
};

/** 預覽、開始及 dispatch 共用的互斥資格分類，legacy 不取得預設資格。 */
export function classifyBackfillCandidate(candidate: BackfillCandidate, input: { now: Date; expectedRequestId?: string; ownedInitialJobId?: string }): BackfillCategory {
  if (input.expectedRequestId && input.expectedRequestId !== candidate.requestId) return "PROCESSED";
  if (candidate.status !== BACKFILL_FILTERS.status) return "INACTIVE";
  if (!candidate.requestId || candidate.source !== BACKFILL_FILTERS.source || candidate.noticeVersion !== BACKFILL_FILTERS.noticeVersion || !candidate.expiresAt
    || !candidate.retentionDays || !Number.isInteger(candidate.retentionDays) || candidate.retentionDays < MIN_DEFERRED_RETENTION_DAYS || candidate.retentionDays > MAX_DEFERRED_RETENTION_DAYS) return "LEGACY";
  const deadline = getPendingRequestDeadline({ requestedAt: candidate.requestedAt, request: { expiresAt: candidate.expiresAt, firstAcceptedAt: candidate.firstAcceptedAt } });
  if (deadline <= input.now) return "EXPIRED";
  if (deadline.getTime() - input.now.getTime() < BACKFILL_MINIMUM_REMAINING_MS) return "INSUFFICIENT_TIME";
  if (candidate.firstAcceptedAt || candidate.initialDeliveryId && candidate.initialDeliveryId !== input.ownedInitialJobId || candidate.hasPendingWork) return "PROCESSED";
  return "ELIGIBLE";
}

/** 預覽統計只保留 aggregate，不保存收件人清單。 */
export function emptyBackfillCounts(): BackfillCounts {
  return { ELIGIBLE: 0, PROCESSED: 0, INACTIVE: 0, EXPIRED: 0, INSUFFICIENT_TIME: 0, LEGACY: 0 };
}
