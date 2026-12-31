import type { PostType } from "@/modules/posts";

export type FixedPage = "about" | "collaboration";

type Fields = {
  /** 產業、成果指標與品牌。 */
  caseDetails: boolean;
  /** 隱藏頁面標題區的開關。 */
  hideTitle: boolean;
  /** 頁面自己的前台開關；關於我由導覽設定控制，文章由發布狀態控制。 */
  visibility: boolean;
  /** 固定頁面的摘要與人物圖片；文章的摘要每篇都有，不列在這裡。 */
  intro: boolean;
};

/** 各類型才有的欄位，由各類型的表單讀取；標題、內文與搜尋設定每種都有。 */
export const CONTENT_FIELDS: Record<PostType | FixedPage, Fields> = {
  ARTICLE: { caseDetails: false, hideTitle: false, visibility: false, intro: false },
  CASE: { caseDetails: true, hideTitle: false, visibility: false, intro: false },
  about: { caseDetails: false, hideTitle: true, visibility: false, intro: true },
  collaboration: { caseDetails: false, hideTitle: false, visibility: true, intro: false },
};
