/** 有草稿流程的頁面；代號同時是變更紀錄的項目類型。 */
export const DRAFT_PAGES = ["homepage", "about", "collaboration", "services"] as const;
export type DraftPage = (typeof DRAFT_PAGES)[number];

export function isDraftPage(value: string): value is DraftPage {
  return (DRAFT_PAGES as readonly string[]).includes(value);
}

/** 發布與直接修改公開內容。 */
export const PAGE_PUBLISH_PERMISSION = "settings:manage";
/** 讀寫草稿、預覽、檢視變更紀錄與還原到草稿；具有任一項即可。 */
export const PAGE_DRAFT_PERMISSIONS = [PAGE_PUBLISH_PERMISSION, "pages:draft"];
