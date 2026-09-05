/** 保守的本地寄送預算，與 provider 帳號其他用量分開計算。 */
export const DEFAULT_NEWSLETTER_DAILY_LIMIT = 80;
export const DEFAULT_NEWSLETTER_MONTHLY_LIMIT = 2_400;
export const DELIVERY_ATTEMPT_LIMIT = 10;
export const DELIVERY_RUN_BUDGET_MS = 20_000;
export const DELIVERY_TIMEOUT_MS = 5_000;
export const DELIVERY_INTERVAL_MS = 1_000;
export const DELIVERY_LEASE_MS = 60_000;
export const DELIVERY_COOLDOWN_MS = 600_000;

/** 既有待辦／不明結果或冷卻期間不能藉讀者重提建立新 logical delivery。 */
export function suppressNewDelivery(latest: { status: string; requestedAt: Date; lastAttemptAt: Date | null } | null, requestedAt: Date): boolean {
  return latest !== null && (["QUEUED", "SENDING", "UNKNOWN"].includes(latest.status)
    || requestedAt.getTime() - (latest.lastAttemptAt ?? latest.requestedAt).getTime() < DELIVERY_COOLDOWN_MS);
}

/** UTC 週期識別及下一次重置時間。 */
export function deliveryQuotaPeriods(now: Date) {
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const nextDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { day: `day:${day}`, month: `month:${month}`, nextDay, nextMonth };
}
