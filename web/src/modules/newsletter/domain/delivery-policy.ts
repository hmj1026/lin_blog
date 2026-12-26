import { utcDateKey } from "@/lib/format";

/** 保守的本地寄送預算，與 provider 帳號其他用量分開計算。 */
export const DEFAULT_NEWSLETTER_DAILY_LIMIT = 80;
/** 全站每月寄送預算的預設值；與每日預算同時生效，先用完者先停止。 */
export const DEFAULT_NEWSLETTER_MONTHLY_LIMIT = 2_400;
/** 補寄批次每日可用的預設額度，包含在全站每日預算內，為讀者即時信件保留餘額。 */
export const DEFAULT_NEWSLETTER_BACKFILL_DAILY_LIMIT = 60;
/** 單次維護排程最多嘗試寄出的信件數，其餘留給下一輪。 */
export const DELIVERY_ATTEMPT_LIMIT = 10;
/** 單次維護排程可用於寄信的時間；剩餘時間不足一次逾時就不再開始新的寄送。 */
export const DELIVERY_RUN_BUDGET_MS = 20_000;
/** 等待寄信服務商回應的上限；逾時代表結果不明，不代表寄送失敗。 */
export const DELIVERY_TIMEOUT_MS = 5_000;
/** 兩次呼叫寄信服務商的最短間隔，由所有 worker 共用。 */
export const DELIVERY_INTERVAL_MS = 1_000;
/** worker 獨占寄送權的期限；程序中斷後，其他 worker 等期限過後才能接手。 */
export const DELIVERY_LEASE_MS = 60_000;
/** 同一位讀者再次要求寄信的冷卻時間，避免重複寄信。 */
export const DELIVERY_COOLDOWN_MS = 600_000;

/** 尚未有最終結果的工作狀態；預覽、批次、測試去重與重寄抑制共用。 */
export const UNFINISHED_DELIVERY_STATUSES = ["QUEUED", "RETRYABLE", "SENDING", "UNKNOWN"] as const;

/** 既有待辦／不明結果或冷卻期間不能藉讀者重提建立新 logical delivery。 */
export function suppressNewDelivery(latest: { status: string; requestedAt: Date; lastAttemptAt: Date | null } | null, requestedAt: Date): boolean {
  return latest !== null && ((UNFINISHED_DELIVERY_STATUSES as readonly string[]).includes(latest.status)
    || requestedAt.getTime() - (latest.lastAttemptAt ?? latest.requestedAt).getTime() < DELIVERY_COOLDOWN_MS);
}

/** UTC 週期識別及下一次重置時間。 */
export function deliveryQuotaPeriods(now: Date) {
  const day = utcDateKey(now);
  const month = day.slice(0, 7);
  const nextDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { day: `day:${day}`, month: `month:${month}`, nextDay, nextMonth };
}

/** 後台與 application 共用預算規則，不依賴 UI 或資料庫。 */
export function validateNewsletterBudgets(value: { newsletterDailyLimit: number; newsletterMonthlyLimit: number; newsletterBackfillDailyLimit: number }): string | null {
  if ([value.newsletterDailyLimit, value.newsletterMonthlyLimit, value.newsletterBackfillDailyLimit].some((limit) => !Number.isInteger(limit) || limit <= 0 || limit > 2_147_483_647)) return "寄信預算必須是 1–2147483647 的整數";
  return value.newsletterBackfillDailyLimit > value.newsletterDailyLimit ? "補寄日預算不得高於全站日預算" : null;
}

/** 同一 key 的有限退避；總嘗試上限為首次加上每段退避各一次。 */
export const DELIVERY_RETRY_DELAYS_MS = [300_000, 1_800_000, 7_200_000] as const;
/** 從首次嘗試起，可用同一個 idempotency key 重試的期限；超過後須人工核對。 */
export const DELIVERY_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;

/** 依前次失敗時間排程，不因 worker 重啟重置 attempt。 */
export function nextDeliveryRetry(input: { attempts: number; firstAttemptAt: Date | null; now: Date; retryAfterSeconds?: number }): Date | null {
  const delay = DELIVERY_RETRY_DELAYS_MS[input.attempts - 1];
  if (delay === undefined || !input.firstAttemptAt) return null;
  const next = new Date(input.now.getTime() + Math.max(delay, (input.retryAfterSeconds ?? 0) * 1000));
  return next.getTime() < input.firstAttemptAt.getTime() + DELIVERY_RETRY_WINDOW_MS ? next : null;
}

/** 安全 key 視窗獨立於排程，手動操作也不能重置它。 */
export function isWithinDeliveryRetryWindow(job: { attempts: number; firstAttemptAt: Date | null }, now: Date): boolean {
  return job.attempts <= DELIVERY_RETRY_DELAYS_MS.length && job.firstAttemptAt !== null && now.getTime() >= job.firstAttemptAt.getTime() && now.getTime() < job.firstAttemptAt.getTime() + DELIVERY_RETRY_WINDOW_MS;
}
