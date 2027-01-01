"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  calculateAdBudget,
  calculateAdPerformance,
  calculatorDefinitions,
  classifyBudgetProfit,
  formatInteger,
  formatRoas,
  omitInvalidOptional,
  type CalculatorInput,
  type CalculatorKey,
} from "@/modules/tools/client";
import { useDelayedText } from "./use-delayed-text";

type Result = { label: string; value: string; rows: Array<[string, string]>; verdict: string | null };

function budgetVerdict(amount: number) {
  const classification = classifyBudgetProfit(amount);
  if (classification === "兩平") return "每筆成交扣掉廣告費後，剛好兩平。";
  const value = formatInteger(Math.abs(amount));
  return classification === "剩餘"
    ? `每筆成交扣掉廣告費後，還剩約 ${value} 元毛利。`
    : `廣告費比每筆毛利多 ${value} 元。先提高詢問率或成交率，再加預算。`;
}

function calculate(key: CalculatorKey, input: CalculatorInput): { fields: string[] } | { fields: string[]; result: Result } {
  if (key === "ad-budget") {
    const budget = calculateAdBudget(input);
    if (!budget.ok) return { fields: budget.fields };
    const { monthlyAdSpend, clicks, inquiries, adCostPerDeal, profitAfterAdCostPerDeal: profit } = budget.value;
    return { fields: [], result: {
      label: "預估每月廣告費",
      value: `${formatInteger(monthlyAdSpend)} 元`,
      rows: [
        ["需要的點擊", `${formatInteger(clicks)} 次`],
        ["需要的詢問", `${formatInteger(inquiries)} 筆`],
        ["每筆成交的廣告費", `${formatInteger(adCostPerDeal)} 元`],
      ],
      verdict: profit === undefined ? null : budgetVerdict(profit),
    } };
  }
  const performance = calculateAdPerformance(input);
  if (!performance.ok) return { fields: performance.fields };
  const { grossProfitAfterAdSpend, roas, breakEvenRoas } = performance.value;
  return { fields: [], result: {
    label: "扣掉廣告費後的毛利",
    value: `${formatInteger(grossProfitAfterAdSpend)} 元`,
    rows: [["目前 ROAS", formatRoas(roas)], ["損益兩平 ROAS", formatRoas(breakEvenRoas)]],
    verdict: classifyBudgetProfit(grossProfitAfterAdSpend) === "虧損"
      ? `營收至少要 ${formatInteger(Number(input.adSpend) * breakEvenRoas)} 元，才能打平廣告費。`
      : "廣告費有賺回來。還要再扣人事、運費等其他成本。",
  } };
}

export function Calculator({ calculatorKey, defaults }: { calculatorKey: CalculatorKey; defaults: CalculatorInput }) {
  const [values, setValues] = useState(defaults);
  const [edited, setEdited] = useState(false);
  const hydrated = useHydrated();
  const id = useId();
  const usable = omitInvalidOptional(calculatorKey, values);
  const outcome = calculate(calculatorKey, usable.input);
  const result = "result" in outcome ? outcome.result : null;
  const errors = [...usable.ignored, ...outcome.fields];
  const summary = !result
    ? "無法計算，請修正標示的欄位。"
    : `${result.label} ${result.value}${result.verdict ? `。${result.verdict}` : ""}${usable.ignored.length ? "；有欄位未列入計算，請修正標示的欄位。" : ""}`;
  const announcement = useDelayedText(edited ? summary : "");
  const change = (next: CalculatorInput) => {
    setValues(next);
    setEdited(true);
  };
  return (
    <div className="tool-calculator">
      <div className="tool-split">
        <div className="tool-split-main">
          {calculatorDefinitions[calculatorKey].fields.map((field) => {
            const invalid = errors.includes(field.key);
            const fieldId = `${id}-${field.key}`;
            return (
              <div className="tool-field" key={field.key}>
                <label htmlFor={fieldId}>{field.label}（{field.unit}{field.optional && "，選填"}）</label>
                <input
                  id={fieldId}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={!hydrated}
                  value={values[field.key] ?? ""}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? `${fieldId}-error` : undefined}
                  onChange={(event) => change({ ...values, [field.key]: event.target.value })}
                />
                {invalid && (
                  <p className="tool-field-error" id={`${fieldId}-error`}>
                    請輸入大於 0 且不超過 {formatInteger(field.max)} 的數字{field.optional && "，或留空"}。
                  </p>
                )}
              </div>
            );
          })}
          <Button type="button" variant="secondary" className="dark:bg-base-100" disabled={!hydrated} onClick={() => change(defaults)}>
            恢復預設
          </Button>
        </div>
        <div className="tool-result">
          {result ? (
            <>
              <div className="tool-result-primary">
                <span>{result.label}</span>
                <p>{result.value}</p>
              </div>
              <dl>
                {result.rows.map(([term, value]) => (
                  <div key={term}>
                    <dt>{term}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {result.verdict && <p className="tool-verdict">{result.verdict}</p>}
            </>
          ) : <p>請修正標示的欄位。</p>}
        </div>
      </div>
      <p className="tool-hint">預設數字只是範例，請換成你自己的數據。</p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
    </div>
  );
}
