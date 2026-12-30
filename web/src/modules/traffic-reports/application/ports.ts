import type { AdviceRules } from "../domain/advice";
import type { DateRange, SearchPageRow, SearchQueryRow, SessionRow } from "../domain/report";

/** 讀取失敗時拋出 TrafficReportError，不以空清單代替。 */
export interface SessionSource {
  readSessions(range: DateRange): Promise<SessionRow[]>;
}

export interface SearchSource {
  readPages(range: DateRange): Promise<SearchPageRow[]>;
  /** 只含點擊最高的 100 個字詞，罕見字詞也不會列出；該頁總數請取自 readPages。 */
  readQueries(params: DateRange & { page: string }): Promise<SearchQueryRow[]>;
}

/** 尚未設定、設定格式錯誤或可以讀取。 */
export type Connection<Source> =
  | { status: "ready"; source: Source }
  | { status: "unconfigured"; missing: string[] }
  | { status: "invalid" };

export interface AdviceRulesRepository {
  /** 從未儲存時為 null；內容格式由使用端驗證。 */
  read(): Promise<unknown>;
  write(rules: AdviceRules): Promise<void>;
}
