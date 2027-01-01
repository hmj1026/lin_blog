import { describe, expect, it } from "vitest";
import { calculatorDefinitions, calculateAdBudget, calculateAdPerformance, formatInteger, formatRoas } from "@/modules/tools/domain/calculators";

const budget = { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 };
const performance = { adSpend: 30_000, revenue: 120_000, grossMarginRate: 45 };

describe("互動工具公式", () => {
  it("依完整精度計算廣告預算與選填毛利", () => {
    const result = calculateAdBudget(budget);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.inquiries).toBe(80);
    expect(result.value.clicks).toBeCloseTo(80 / 0.03);
    expect(result.value.monthlyAdSpend).toBeCloseTo(32_000);
    expect(result.value.adCostPerDeal).toBeCloseTo(1_600);
    const profit = calculateAdBudget({ ...budget, grossProfitPerDeal: 2_000 });
    const loss = calculateAdBudget({ ...budget, grossProfitPerDeal: 1_000 });
    expect(profit.ok && profit.value.profitAfterAdCostPerDeal).toBeCloseTo(400);
    expect(loss.ok && loss.value.profitAfterAdCostPerDeal).toBeCloseTo(-600);
  });
  it("計算廣告成效", () => {
    expect(calculateAdPerformance(performance)).toMatchObject({ ok: true, value: { grossProfitAfterAdSpend: 24_000, roas: 4, breakEvenRoas: 1 / 0.45 } });
  });
  it("僅在顯示時格式化金額、次數與 ROAS", () => {
    expect(formatInteger(32_000.49)).toBe("32,000");
    expect(formatInteger(2.5)).toBe("3");
    expect(formatRoas(4)).toBe("4.00");
    expect(formatRoas(1 / 0.45)).toBe("2.22");
  });
  it("登錄兩種試算器與欄位宣告", () => {
    expect(Object.keys(calculatorDefinitions).sort()).toEqual(["ad-budget", "ad-performance"]);
    for (const definition of Object.values(calculatorDefinitions)) {
      expect(definition.fields.length).toBeGreaterThan(0);
      for (const field of definition.fields) expect(field).toEqual(expect.objectContaining({ key: expect.any(String), label: expect.any(String), unit: expect.any(String), max: expect.any(Number), optional: expect.any(Boolean) }));
    }
  });
  it.each(["", " ", 0, -1, "abc", NaN, Infinity])("必填值 %s 無法計算並指出欄位", (value) => {
    expect(calculateAdBudget({ ...budget, deals: value })).toMatchObject({ ok: false, fields: expect.arrayContaining(["deals"]) });
    expect(calculateAdPerformance({ ...performance, adSpend: value })).toMatchObject({ ok: false, fields: expect.arrayContaining(["adSpend"]) });
  });
  it.each([
    ["deals", 1_000_001], ["closeRate", 100.01], ["inquiryRate", 100.01], ["costPerClick", 1_000_000_001], ["grossProfitPerDeal", 1_000_000_001],
  ])("預算欄位 %s 超過上限時指出欄位", (field, value) => {
    expect(calculateAdBudget({ ...budget, [field]: value })).toMatchObject({ ok: false, fields: expect.arrayContaining([field]) });
  });
  it.each([["adSpend", 1_000_000_001], ["revenue", 1_000_000_001], ["grossMarginRate", 100.01]])("成效欄位 %s 超過上限時指出欄位", (field, value) => {
    expect(calculateAdPerformance({ ...performance, [field]: value })).toMatchObject({ ok: false, fields: expect.arrayContaining([field]) });
  });
  it("允許選填毛利空白，拒絕無效的已填毛利", () => {
    expect(calculateAdBudget({ ...budget, grossProfitPerDeal: "" }).ok).toBe(true);
    expect(calculateAdBudget({ ...budget, grossProfitPerDeal: -1 })).toMatchObject({ ok: false, fields: ["grossProfitPerDeal"] });
  });
  it("極小比率導致運算溢位時不回傳結果", () => {
    expect(calculateAdBudget({ ...budget, inquiryRate: Number.MIN_VALUE })).toMatchObject({ ok: false });
    expect(calculateAdPerformance({ ...performance, grossMarginRate: Number.MIN_VALUE })).toMatchObject({ ok: false });
  });
});

it("試算器欄位依指定名稱與順序顯示", () => {
  expect(calculatorDefinitions["ad-budget"].fields.map((field) => field.label)).toEqual(["每月想成交幾筆", "詢問後成交率", "點擊後詢問率", "每次點擊費用", "每筆成交毛利"]);
  expect(calculatorDefinitions["ad-performance"].fields.map((field) => field.label)).toEqual(["廣告費", "廣告帶來的營收", "毛利率"]);
});

it("金額顯示不出現負零，判讀與顯示的捨入一致", async () => {
  const client = await import("@/modules/tools/client");
  const classify = (client as Record<string, unknown>).classifyBudgetProfit as (amount: number) => string;
  expect(formatInteger(-0.1)).toBe("0");
  expect(typeof classify).toBe("function");
  expect(classify(-0.1)).toBe("兩平");
  expect(classify(0.1)).toBe("兩平");
  expect(classify(1)).toBe("剩餘");
  expect(classify(-1)).toBe("虧損");
  const result = calculateAdBudget({ ...budget, grossProfitPerDeal: 1_600 });
  expect(result.ok).toBe(true);
  if (result.ok) expect(classify(result.value.profitAfterAdCostPerDeal!)).toBe("兩平");
});
