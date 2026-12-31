export const DEFAULT_SITE_SETTING_KEY = "default" as const;

/** 「關於我」SEO 文字的字數上限；表單與伺服器共用。 */
export const ABOUT_SEO_LIMITS = { aboutSeoTitle: 100, aboutSeoDescription: 300 } as const;
/** 「關於我」摘要與人物圖片替代文字的字數上限。 */
export const ABOUT_INTRO_LIMITS = { aboutExcerpt: 300, aboutPortraitAlt: 120 } as const;
