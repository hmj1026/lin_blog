"use client";

import { useId, useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { PlainButton } from "@/components/ui/button";
import {
  calculateAdBudget,
  calculateAdPerformance,
  calculatorDefinitions,
  classifyBudgetProfit,
  formatInteger,
  formatRoas,
} from "@/modules/tools/client";
import type { PublicTool } from "@/modules/tools/client";

function profitMessage(amount: number) {
  const classification = classifyBudgetProfit(amount);
  if (classification === "兩平") return "每筆成交扣掉廣告費後，剛好兩平。";
  const value = formatInteger(Math.abs(amount));
  return `每筆成交扣掉廣告費後，${classification === "剩餘" ? "還剩" : "虧"} ${value} 元。`;
}

export function Calculator({ tool }: { tool: Extract<PublicTool, { kind: "CALCULATOR" }> }) {
  const [values, setValues] = useState(tool.content.defaults);
  const hydrated = useHydrated();
  const id = useId();
  const key = tool.calculatorKey;
  const budget = key === "ad-budget" ? calculateAdBudget(values) : null;
  const performance = key === "ad-performance" ? calculateAdPerformance(values) : null;
  const errors = budget && !budget.ok ? budget.fields : performance && !performance.ok ? performance.fields : [];
  return (
    <div className="tool-calculator">
      <div className="tool-calculator-inputs">
        <p className="tool-calculator-hint">預設數字只是範例，請換成你自己的數據。</p>
        <div className="tool-calculator-fields">
          {calculatorDefinitions[key].fields.map((field) => {
            const invalid = errors.includes(field.key);
            const fieldId = `${id}-${field.key}`;
            return (
              <div className="tool-calculator-field" key={field.key}>
                <label htmlFor={fieldId}>{field.label}（{field.unit}）</label>
                <input
                  id={fieldId}
                  type="text"
                  inputMode="decimal"
                  disabled={!hydrated}
                  value={values[field.key] ?? ""}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? `${fieldId}-error` : undefined}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                />
                {invalid && (
                  <p id={`${fieldId}-error`}>請輸入大於 0 且不超過 {formatInteger(field.max)} 的數字。</p>
                )}
              </div>
            );
          })}
        </div>
        <PlainButton type="button" onClick={() => setValues(tool.content.defaults)}>恢復預設</PlainButton>
      </div>
      <div className="tool-calculator-results" aria-live="polite">
        {budget?.ok && (
          <>
            <div className="tool-result-primary">
              <span>每月廣告費</span>
              <p>{formatInteger(budget.value.monthlyAdSpend)} 元</p>
            </div>
            <dl>
              <div>
                <dt>需要的詢問</dt>
                <dd>{formatInteger(budget.value.inquiries)}</dd>
              </div>
              <div>
                <dt>需要的點擊</dt>
                <dd>{formatInteger(budget.value.clicks)}</dd>
              </div>
              <div>
                <dt>每筆成交的廣告費</dt>
                <dd>{formatInteger(budget.value.adCostPerDeal)} 元</dd>
              </div>
            </dl>
            {budget.value.profitAfterAdCostPerDeal !== undefined && (
              <p className="tool-result-verdict">{profitMessage(budget.value.profitAfterAdCostPerDeal)}</p>
            )}
          </>
        )}
        {performance?.ok && (
          <>
            <div className="tool-result-primary">
              <span>扣掉廣告費後的毛利</span>
              <p>{formatInteger(performance.value.grossProfitAfterAdSpend)} 元</p>
            </div>
            <dl>
              <div>
                <dt>目前 ROAS</dt>
                <dd>{formatRoas(performance.value.roas)}</dd>
              </div>
              <div>
                <dt>損益兩平 ROAS</dt>
                <dd>{formatRoas(performance.value.breakEvenRoas)}</dd>
              </div>
            </dl>
          </>
        )}
      </div>
    </div>
  );
}
