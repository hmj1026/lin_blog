/** 伺服器頁面要判斷 ?tab=，因此不放在頁籤的客戶端元件裡。 */
export const APPEARANCE_TABS = { home: "首頁", images: "版面圖片", layout: "版型" } as const;
export type AppearanceTab = keyof typeof APPEARANCE_TABS;
export const APPEARANCE_TAB_KEYS = Object.keys(APPEARANCE_TABS) as AppearanceTab[];
export const isAppearanceTab = (value: unknown): value is AppearanceTab => APPEARANCE_TAB_KEYS.includes(value as AppearanceTab);
