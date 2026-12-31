import type { RevisionContext } from "@/modules/revisions";
import type { DraftPage } from "../domain";

export type DraftRecord = {
  content: object;
  revision: number;
  baseRevision: number;
  restored: boolean;
  editorName: string | null;
  updatedAt: Date;
};

export type DraftData = { content: object; baseRevision: number; restored: boolean; editorId: string | null };

/** layoutChange、placementKeys（改到的版面圖片位置）只有首頁改了對應內容時才有。 */
export type PublishedChanges = { changedFields: string[]; placementKeys?: string[]; layoutChange?: { from: string; to: string } };

/** 持有該頁鎖的交易；同一頁的草稿與公開內容在此期間不會被其他寫入改變。 */
export interface DraftSession {
  get(): Promise<DraftRecord | null>;
  put(data: DraftData): Promise<DraftRecord>;
  delete(): Promise<void>;
  publicRevision(): Promise<number>;
  /** 寫入公開資料並保留寫入前的內容；content 須已通過發布驗證。 */
  /** 回傳公開內容改變的欄位，供稽核使用。 */
  publish(content: object, revision: RevisionContext): Promise<PublishedChanges>;
}

export interface PageDraftRepository {
  get(page: DraftPage): Promise<DraftRecord | null>;
  publicRevision(page: DraftPage): Promise<number>;
  locked<T>(page: DraftPage, work: (session: DraftSession) => Promise<T>): Promise<T>;
}

/** 各頁內容的驗證；失敗時丟出錯誤。 */
export type DraftContentRules = {
  /** 草稿：只檢查結構與長度，並消毒。 */
  parseDraft(payload: unknown): object;
  /** 發布：完整驗證。 */
  parsePublish(content: object): object;
};
