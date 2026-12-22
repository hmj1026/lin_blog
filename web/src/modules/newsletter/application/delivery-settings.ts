import { error, integer } from "@/lib/validations/fields";
import { z } from "zod";
import { DEFAULT_NEWSLETTER_DAILY_LIMIT, DEFAULT_NEWSLETTER_MONTHLY_LIMIT, DEFAULT_NEWSLETTER_BACKFILL_DAILY_LIMIT, validateNewsletterBudgets } from "../domain/delivery-policy";

/** 本地預算的唯一預設；不代表 provider 帳號限制。 */
export const defaultNewsletterBudgets = {
  newsletterDailyLimit: DEFAULT_NEWSLETTER_DAILY_LIMIT,
  newsletterMonthlyLimit: DEFAULT_NEWSLETTER_MONTHLY_LIMIT,
  newsletterBackfillDailyLimit: DEFAULT_NEWSLETTER_BACKFILL_DAILY_LIMIT,
};

/** PostgreSQL Int 範圍內的正整數。 */
export const newsletterBudgetSchema = integer.positive({ error }).max(2_147_483_647, { error });

/** partial 設定需合併目前值後檢查；DB constraint 同時防止競爭寫入。 */
export const newsletterBudgetsSchema = z.object({
  newsletterDailyLimit: newsletterBudgetSchema,
  newsletterMonthlyLimit: newsletterBudgetSchema,
  newsletterBackfillDailyLimit: newsletterBudgetSchema,
}, { error }).refine((value) => validateNewsletterBudgets(value) === null, "補寄日預算不得高於全站日預算");
