/** 未發布的變更包含的欄位與名稱；活動紀錄只記欄位名稱，不記內容。 */
export const POST_CHANGE_LABELS = {
  slug: "網址代稱", title: "標題", excerpt: "摘要", content: "內容",
  coverImage: "封面圖片", coverImageAlt: "封面替代文字", readingTime: "閱讀時間",
  allowRawHtml: "原始 HTML 模式", showRawHtmlToc: "顯示系統目錄",
  type: "內容類型", publishedAt: "發布時間",
  seoTitle: "SEO 標題", seoDescription: "SEO 說明", ogImage: "分享圖片",
  categoryIds: "分類", tagIds: "標籤",
  industryId: "產業", metrics: "成果指標", brandName: "品牌名稱", brandPublic: "公開品牌名稱",
  casePeriod: "統計期間", caseCoverImage: "案例封面", caseCoverImageAlt: "案例封面替代文字",
} as const;

export type PostChangeField = keyof typeof POST_CHANGE_LABELS;
