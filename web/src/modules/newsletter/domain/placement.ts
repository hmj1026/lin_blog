/** 訂閱表單在版型中的固定位置；不保存網址、來路或 IP，也不參與寄信資格判斷。 */
export const NEWSLETTER_PLACEMENTS = ["FOOTER", "ARTICLE", "HOME"] as const;

export type NewsletterPlacement = (typeof NEWSLETTER_PLACEMENTS)[number];

const LABELS: Record<NewsletterPlacement, string> = { FOOTER: "頁尾", ARTICLE: "文章頁", HOME: "首頁區塊" };

export function isNewsletterPlacement(value: unknown): value is NewsletterPlacement {
  return (NEWSLETTER_PLACEMENTS as readonly unknown[]).includes(value);
}

/** 後台名單與匯出顯示的位置；改版前的資料顯示「未記錄」。 */
export function newsletterPlacementLabel(value: string | null | undefined): string {
  return isNewsletterPlacement(value) ? LABELS[value] : "未記錄";
}
