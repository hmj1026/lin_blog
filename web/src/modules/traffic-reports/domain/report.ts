import { formatTaipeiDate, utcDateKey } from "@/lib/format";

/** 可選的期間；最長 90 天。 */
export type ReportDays = 7 | 28 | 90;

/** 起訖皆含當日的 YYYY-MM-DD。 */
export type DateRange = { startDate: string; endDate: string };

export type ReportPeriod = DateRange & { previousStartDate: string; previousEndDate: string };

/**
 * GA4 工作階段的最細明細；管道、趨勢、文章與裝置都由同一份加總，彼此才會一致。
 * 跨日的工作階段兩天各算一次，總數可能略高於 GA4 後台。
 */
export type SessionRow = {
  date: string;
  /** 進站頁路徑，不含網址參數。 */
  landingPage: string;
  /** GA4 預設管道的英文名稱，例如 Organic Search、AI Assistant。 */
  channel: string;
  sourceMedium: string;
  device: string;
  sessions: number;
  engagedSessions: number;
  engagementSeconds: number;
  keyEvents: number;
};

export type SearchMetrics = { clicks: number; impressions: number; position: number };
export type SearchPageRow = SearchMetrics & { page: string };
export type SearchQueryRow = SearchMetrics & { query: string };

export type ReportFailureCode =
  | "INVALID_CONFIG"
  | "AUTHENTICATION"
  | "PERMISSION"
  | "API_DISABLED"
  | "RATE_LIMITED"
  | "INVALID_REQUEST"
  | "INVALID_RESPONSE"
  | "UNAVAILABLE";

/** 只帶固定代碼，不含 Google 回應的原文。 */
export class TrafficReportError extends Error {
  constructor(readonly code: ReportFailureCode) {
    super(code);
    this.name = "TrafficReportError";
  }
}

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

/** 截至昨天（台北）的本期與同長前期；當天資料不完整，不列入。 */
export function buildReportPeriod(days: ReportDays, now: Date): ReportPeriod {
  const today = Date.parse(formatTaipeiDate(now));
  const daysAgo = (count: number) => utcDateKey(new Date(today - count * DAY_IN_MILLISECONDS));
  return {
    startDate: daysAgo(days),
    endDate: daysAgo(1),
    previousStartDate: daysAgo(days * 2),
    previousEndDate: daysAgo(days + 1),
  };
}
