import { slugError } from "@/lib/validations/slug.schema";

/** 後台表單與伺服器共用的產業規則。 */
export const INDUSTRY_LIMITS = { name: 40, slug: 60 } as const;

export type IndustryInput = { name: string; slug: string; enabled: boolean };

/** 各欄位的錯誤訊息；沒有錯誤時為空物件。 */
export function industryInputErrors({ name, slug }: Pick<IndustryInput, "name" | "slug">): { name?: string; slug?: string } {
  const errors: { name?: string; slug?: string } = {};
  if (!name.trim()) errors.name = "請輸入名稱";
  else if (name.trim().length > INDUSTRY_LIMITS.name) errors.name = `名稱最多 ${INDUSTRY_LIMITS.name} 個字`;
  const slugProblem = slugError(slug.trim());
  if (slugProblem) errors.slug = slugProblem;
  else if (slug.trim().length > INDUSTRY_LIMITS.slug) errors.slug = `網址參數最多 ${INDUSTRY_LIMITS.slug} 個字`;
  return errors;
}
