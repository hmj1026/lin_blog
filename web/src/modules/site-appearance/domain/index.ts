export const SITE_LAYOUTS = ["CLASSIC", "EDITORIAL"] as const;
export type SiteLayout = (typeof SITE_LAYOUTS)[number];

/** 尚未選擇版型時使用；部署後畫面不變。 */
export const DEFAULT_SITE_LAYOUT: SiteLayout = "CLASSIC";

export const SITE_LAYOUT_LABELS: Record<SiteLayout, string> = { CLASSIC: "經典", EDITORIAL: "編輯風" };

/** 判斷外部輸入是否為內建版型。 */
export function isSiteLayout(value: unknown): value is SiteLayout {
  return SITE_LAYOUTS.includes(value as SiteLayout);
}
