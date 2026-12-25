export const CATEGORY_PURPOSES = ["PROFESSIONAL", "LIFE", "HIDDEN"] as const;
export type CategoryPurpose = (typeof CATEGORY_PURPOSES)[number];

/** 後台文章列表「分類」篩選的特殊值：沒有任何使用中分類的文章。 */
export const UNCATEGORIZED_CATEGORY = "none";

/** 隱藏分類不對訪客顯示；後台仍可選用與編輯。 */
export function isVisibleCategory(category: { purpose?: CategoryPurpose }): boolean {
  return category.purpose !== "HIDDEN";
}
