export const CATEGORY_PURPOSES = ["PROFESSIONAL", "LIFE", "HIDDEN"] as const;
export type CategoryPurpose = (typeof CATEGORY_PURPOSES)[number];

/** 隱藏分類不對訪客顯示；後台仍可選用與編輯。 */
export function isVisibleCategory(category: { purpose?: CategoryPurpose }): boolean {
  return category.purpose !== "HIDDEN";
}
