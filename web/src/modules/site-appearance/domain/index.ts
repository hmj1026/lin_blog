/** 內建版型；新增版型從這裡開始，步驟見 docs/development.md「新增版型」。 */
export const SITE_LAYOUT_REGISTRY = {
  CLASSIC: { label: "經典", description: "原有的首頁、導覽與頁尾。" },
  EDITORIAL: { label: "編輯風", description: "以留白與大小圖文交錯呈現的首頁，區塊可調整。" },
} as const satisfies Record<string, { label: string; description: string }>;

export type SiteLayout = keyof typeof SITE_LAYOUT_REGISTRY;
export const SITE_LAYOUTS = Object.keys(SITE_LAYOUT_REGISTRY) as SiteLayout[];

/** 尚未選擇或不認得版型時使用。 */
export const DEFAULT_SITE_LAYOUT: SiteLayout = "CLASSIC";

/** 判斷外部輸入或已儲存的代號是否為內建版型。 */
export function isSiteLayout(value: unknown): value is SiteLayout {
  return typeof value === "string" && Object.hasOwn(SITE_LAYOUT_REGISTRY, value);
}
