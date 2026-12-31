/** 內建版型；新增版型從這裡開始，步驟見 docs/development.md「新增版型」。 */
export const SITE_LAYOUT_REGISTRY = {
  CLASSIC: { label: "經典", description: "原有的首頁、導覽與頁尾。", usesHomepage: false },
  EDITORIAL: { label: "編輯風", description: "以留白與大小圖文交錯呈現的首頁，區塊可調整。", usesHomepage: true },
  NOTEBOOK: { label: "筆記風", description: "紙感筆記本風格，與編輯風共用首頁內容；最新文章以一大多小呈現。", usesHomepage: true },
  V9: { label: "V9", description: "以大幅照片與襯線標題呈現，首頁區塊、服務與版面圖片可自訂。", usesHomepage: true },
} as const satisfies Record<string, { label: string; description: string; usesHomepage: boolean }>;

export type SiteLayout = keyof typeof SITE_LAYOUT_REGISTRY;
export const SITE_LAYOUTS = Object.keys(SITE_LAYOUT_REGISTRY) as SiteLayout[];

/** 使用共用首頁設定的版型；首頁草稿只能以這些版型預覽。 */
export const HOMEPAGE_LAYOUTS = SITE_LAYOUTS.filter((layout) => SITE_LAYOUT_REGISTRY[layout].usesHomepage);

/** 尚未選擇或不認得版型時使用。 */
export const DEFAULT_SITE_LAYOUT: SiteLayout = "CLASSIC";

/** 判斷外部輸入或已儲存的代號是否為內建版型。 */
export function isSiteLayout(value: unknown): value is SiteLayout {
  return typeof value === "string" && Object.hasOwn(SITE_LAYOUT_REGISTRY, value);
}
