import { formatTaipeiDate, parseTaipeiDateTimeInput } from "@/lib/format";
import { clampInt } from "./rules";

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const TAIPEI_OFFSET_IN_MILLISECONDS = 8 * 60 * 60 * 1000;

export type AnalyticsDateRange = {
  days: number;
  since: Date;
  until: Date;
  previousSince: Date;
  previousUntil: Date;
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
  return {
    days,
    since,
    until,
    previousSince,
    previousUntil,
  };
}

/** 期間內的每個台北日期（YYYY-MM-DD，頭尾都包含）；自訂期間沒有長度限制，超過上限時只留最後幾天。 */
export function listTaipeiDays(from: Date, to: Date, limit: number): { days: string[]; truncated: boolean } {
  if (from > to) return { days: [], truncated: false };
  const last = parseTaipeiDateTimeInput(`${formatTaipeiDate(to)}T00:00:00`).getTime();
  const total = Math.ceil((last + DAY_IN_MILLISECONDS - from.getTime()) / DAY_IN_MILLISECONDS);
  const count = Math.min(total, limit);
  return {
    days: Array.from({ length: count }, (_, index) => formatTaipeiDate(new Date(last - (count - 1 - index) * DAY_IN_MILLISECONDS))),
    truncated: total > limit,
  };
}

/** 遮罩瀏覽明細中的網路位址，避免預設揭露完整識別資訊。 */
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
