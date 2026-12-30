import { utcDateKey } from "@/lib/format";
import { clampInt } from "./rules";

export const ANALYTICS_TIME_ZONE = "Asia/Taipei";

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const TAIPEI_OFFSET_IN_MILLISECONDS = 8 * 60 * 60 * 1000;

export type AnalyticsDateRange = {
  days: number;
  timeZone: typeof ANALYTICS_TIME_ZONE;
  since: Date;
  until: Date;
  previousSince: Date;
  previousUntil: Date;
  dateKeys: string[];
};

/** 建立以 Asia/Taipei 日界線切分、最長 90 天的本期與同長前期範圍。 */
export function buildAnalyticsDateRange(params: { days: number; now: Date }): AnalyticsDateRange {
  const days = clampInt(params.days, 1, 90);
  const taipeiNow = new Date(params.now.getTime() + TAIPEI_OFFSET_IN_MILLISECONDS);
  const currentLocalDay = Date.UTC(
    taipeiNow.getUTCFullYear(),
    taipeiNow.getUTCMonth(),
    taipeiNow.getUTCDate()
  );
  const sinceLocal = currentLocalDay - (days - 1) * DAY_IN_MILLISECONDS;
  const untilLocal = currentLocalDay + DAY_IN_MILLISECONDS;
  const since = new Date(sinceLocal - TAIPEI_OFFSET_IN_MILLISECONDS);
  const until = new Date(untilLocal - TAIPEI_OFFSET_IN_MILLISECONDS);
  const previousUntil = since;
  const previousSince = new Date(since.getTime() - days * DAY_IN_MILLISECONDS);
  const dateKeys = Array.from({ length: days }, (_, index) =>
    utcDateKey(new Date(sinceLocal + index * DAY_IN_MILLISECONDS))
  );

  return {
    days,
    timeZone: ANALYTICS_TIME_ZONE,
    since,
    until,
    previousSince,
    previousUntil,
    dateKeys,
  };
}

/** 依指定日期序列補齊沒有事件的零值日期。 */
export function fillDailyTrend(
  dateKeys: string[],
  rows: Array<{ date: string; count: number }>
): Array<{ date: string; count: number }> {
  const counts = new Map(rows.map((row) => [row.date, row.count]));
  return dateKeys.map((date) => ({ date, count: counts.get(date) ?? 0 }));
}

/** 遮罩事件稽核中的網路位址，避免預設揭露完整識別資訊。 */
export function maskIpAddress(ip: string): string {
  if (ip.includes(":")) {
    // 不可用 filter(Boolean) 收合 `::` 零壓縮產生的空群組，否則會把壓縮後的低位段（介面識別碼）
    // 誤當成高位段保留而外洩。改為保留 `::` 之前、至多 3 個明確高位段，其餘一律遮蔽。
    const prefix: string[] = [];
    for (const segment of ip.split(":")) {
      if (segment === "" || prefix.length >= 3) break;
      prefix.push(segment);
    }
    return prefix.length > 0 ? `${prefix.join(":")}:xxxx` : "已遮罩";
  }
  const segments = ip.split(".");
  if (segments.length === 4) return `${segments.slice(0, 3).join(".")}.xxx`;
  return "已遮罩";
}

/** 計算本期相對前期百分比；前期為零且本期有值時回傳 null 表示新流量。 */
export function calculatePercentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}
