export type CalculatorInput = Record<string, number | string | undefined | null>;
export type CalculatorField = { key: string; label: string; unit: string; max: number; optional: boolean };
const money = 1_000_000_000;
export const calculatorDefinitions = {
  "ad-budget": { fields: [
    { key: "deals", label: "每月想成交幾筆", unit: "筆", max: 1_000_000, optional: false },
    { key: "closeRate", label: "詢問後成交率", unit: "%", max: 100, optional: false },
    { key: "inquiryRate", label: "點擊後詢問率", unit: "%", max: 100, optional: false },
    { key: "costPerClick", label: "每次點擊費用", unit: "元", max: money, optional: false },
    { key: "grossProfitPerDeal", label: "每筆成交毛利", unit: "元", max: money, optional: true },
  ] },
  "ad-performance": { fields: [
    { key: "adSpend", label: "廣告費", unit: "元", max: money, optional: false },
    { key: "revenue", label: "廣告帶來的營收", unit: "元", max: money, optional: false },
    { key: "grossMarginRate", label: "毛利率", unit: "%", max: 100, optional: false },
  ] },
} satisfies Record<string, { fields: CalculatorField[] }>;
export type CalculatorKey = keyof typeof calculatorDefinitions;
export function isCalculatorKey(key: unknown): key is CalculatorKey {
  return typeof key === "string" && Object.hasOwn(calculatorDefinitions, key);
}
export function invalidCalculatorFields(key: CalculatorKey, input: CalculatorInput): string[] {
  return calculatorDefinitions[key].fields.filter((field) => {
    const value = input[field.key];
    if (value == null || (typeof value === "string" && !value.trim())) return !field.optional;
    const number = Number(value);
    return !Number.isFinite(number) || number <= 0 || number > field.max;
  }).map((field) => field.key);
}
/** 前台用：選填欄位填錯時不拿來計算，其他結果照常；`ignored` 供該欄提示。 */
export function omitInvalidOptional(key: CalculatorKey, input: CalculatorInput) {
  const invalid = invalidCalculatorFields(key, input);
  const ignored = calculatorDefinitions[key].fields.filter((field) => field.optional && invalid.includes(field.key)).map((field) => field.key);
  return { input: Object.fromEntries(Object.entries(input).filter(([name]) => !ignored.includes(name))), ignored };
}
type Result<T> = { ok: true; value: T } | { ok: false; fields: string[] };
export function calculateAdBudget(input: CalculatorInput): Result<{ inquiries: number; clicks: number; monthlyAdSpend: number; adCostPerDeal: number; profitAfterAdCostPerDeal?: number }> {
  const fields = invalidCalculatorFields("ad-budget", input);
  if (fields.length) return { ok: false, fields };
  const inquiries = Number(input.deals) / (Number(input.closeRate) / 100);
  const clicks = inquiries / (Number(input.inquiryRate) / 100);
  const monthlyAdSpend = clicks * Number(input.costPerClick);
  const adCostPerDeal = monthlyAdSpend / Number(input.deals);
  const gross = input.grossProfitPerDeal;
  const value = { inquiries, clicks, monthlyAdSpend, adCostPerDeal, ...(gross != null && String(gross).trim() ? { profitAfterAdCostPerDeal: Number(gross) - adCostPerDeal } : {}) };
  return Object.values(value).every(Number.isFinite) ? { ok: true, value } : { ok: false, fields: ["closeRate", "inquiryRate"] };
}
export function calculateAdPerformance(input: CalculatorInput): Result<{ grossProfitAfterAdSpend: number; roas: number; breakEvenRoas: number }> {
  const fields = invalidCalculatorFields("ad-performance", input);
  if (fields.length) return { ok: false, fields };
  const margin = Number(input.grossMarginRate) / 100;
  const value = { grossProfitAfterAdSpend: Number(input.revenue) * margin - Number(input.adSpend), roas: Number(input.revenue) / Number(input.adSpend), breakEvenRoas: 1 / margin };
  return Object.values(value).every(Number.isFinite) ? { ok: true, value } : { ok: false, fields: ["grossMarginRate", "adSpend"] };
}
export const formatInteger = (value: number): string => new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 }).format(Math.round(Math.abs(value)) === 0 ? 0 : value);
export function classifyBudgetProfit(amount: number): "剩餘" | "兩平" | "虧損" {
  const rounded = Math.sign(amount) * Math.round(Math.abs(amount));
  return rounded > 0 ? "剩餘" : rounded < 0 ? "虧損" : "兩平";
}
export const formatRoas = (value: number): string => new Intl.NumberFormat("zh-TW", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
