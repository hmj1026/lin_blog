import {
  buildReportPeriod,
  TrafficReportError,
  type ReportDays,
  type ReportFailureCode,
  type ReportPeriod,
  type SearchPageRow,
  type SearchQueryRow,
  type SessionRow,
} from "../domain/report";
import type { Connection, SearchSource, SessionSource } from "./ports";
import { createReportCache } from "./report-cache";

type LoadedReport<Row> =
  | { status: "ok"; rows: Row[]; period: ReportPeriod; fetchedAt: Date }
  | { status: "failed"; code: ReportFailureCode };

/** 畫面必須分別處理三種結果；失敗與未設定都不可顯示成 0。 */
export type TrafficReport<Row> = LoadedReport<Row> | { status: "unconfigured"; missing: string[] };

export function createTrafficReportUseCases(deps: {
  sessions: Connection<SessionSource>;
  search: Connection<SearchSource>;
  now?: () => Date;
  warn?: (event: string, context: { report: string; code: ReportFailureCode }) => void;
}) {
  const now = deps.now ?? (() => new Date());
  const warn = deps.warn ?? (() => undefined);
  const remember = createReportCache(now);

  async function read<Source, Row>(
    connection: Connection<Source>,
    report: string,
    params: { days: ReportDays; key?: string },
    load: (source: Source, period: ReportPeriod) => Promise<Row[]>
  ): Promise<TrafficReport<Row>> {
    if (connection.status === "unconfigured") return connection;
    if (connection.status === "invalid") return { status: "failed", code: "INVALID_CONFIG" };

    const period = buildReportPeriod(params.days, now());
    return remember([report, period.startDate, period.endDate, params.key].join("|"), async (): Promise<LoadedReport<Row>> => {
      try {
        const rows = await load(connection.source, period);
        return { status: "ok", rows, period, fetchedAt: now() };
      } catch (error) {
        const code = error instanceof TrafficReportError ? error.code : "UNAVAILABLE";
        warn("traffic_reports.read_failed", { report, code });
        return { status: "failed", code };
      }
    });
  }

  return {
    /** 本期與前期的工作階段明細，以 `date` 區分。 */
    getSessions: (params: { days: ReportDays }): Promise<TrafficReport<SessionRow>> =>
      read(deps.sessions, "sessions", params, (source, period) =>
        source.readSessions({ startDate: period.previousStartDate, endDate: period.endDate })),

    /** 本期各網頁的搜尋成效；最近兩三天的資料 Google 可能尚未提供。 */
    getSearchPages: (params: { days: ReportDays }): Promise<TrafficReport<SearchPageRow>> =>
      read(deps.search, "search_pages", params, (source, { startDate, endDate }) => source.readPages({ startDate, endDate })),

    /** 本期單一網頁的搜尋字詞；`page` 為完整公開網址。 */
    getSearchQueries: ({ days, page }: { days: ReportDays; page: string }): Promise<TrafficReport<SearchQueryRow>> =>
      read(deps.search, "search_queries", { days, key: page }, (source, { startDate, endDate }) =>
        source.readQueries({ startDate, endDate, page })),
  };
}
