import { z } from "zod";
import { DEFAULT_ADVICE_RULES, type AdviceRules } from "../domain/advice";
import type { AdviceRulesRepository } from "./ports";

const PERCENT = "百分比請輸入 1 到 100 的整數";
const SESSIONS = "進站次數請輸入 1 到 100000 的整數";
const percent = z.number({ error: PERCENT }).int(PERCENT).min(1, PERCENT).max(100, PERCENT);

const rulesSchema = z.strictObject({
  minSessions: z.number({ error: SESSIONS }).int(SESSIONS).min(1, SESSIONS).max(100_000, SESSIONS),
  clickRateRatio: percent,
  engagementBelow: percent,
  aiShare: percent,
  socialShare: percent,
  searchShare: percent,
  engagementAbove: percent,
}) satisfies z.ZodType<AdviceRules>;

export function createAdviceRules(deps: { rules: AdviceRulesRepository }) {
  return {
    /** 尚未調整，或儲存的內容與目前格式不符時使用預設門檻。 */
    async get(): Promise<AdviceRules> {
      const stored = rulesSchema.safeParse(await deps.rules.read());
      return stored.success ? stored.data : DEFAULT_ADVICE_RULES;
    },

    async update(input: unknown): Promise<AdviceRules> {
      const rules = rulesSchema.parse(input);
      await deps.rules.write(rules);
      return rules;
    },
  };
}
