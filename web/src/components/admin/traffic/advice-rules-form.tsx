"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { DEFAULT_ADVICE_RULES, type AdviceRules } from "@/modules/traffic-reports/client";

/** 依判斷順序排列。 */
const FIELDS: Array<{ key: keyof AdviceRules; label: string; unit: string }> = [
  { key: "minSessions", label: "進站滿多少次才判斷", unit: "次" },
  { key: "clickRateRatio", label: "搜尋點擊率低於全站的", unit: "%" },
  { key: "engagementBelow", label: "互動率比全站低", unit: "個百分點以上" },
  { key: "aiShare", label: "AI 助理來源占", unit: "% 以上" },
  { key: "socialShare", label: "社群來源超過", unit: "%" },
  { key: "searchShare", label: "且搜尋來源低於", unit: "%" },
  { key: "engagementAbove", label: "互動率比全站高", unit: "個百分點以上" },
];
const MAX_PERCENT = 100;
const MAX_SESSIONS = 100_000;

const toText = (rules: AdviceRules) => Object.fromEntries(FIELDS.map(({ key }) => [key, String(rules[key])])) as Record<keyof AdviceRules, string>;

/** 調整「建議檢查的文章」的判斷門檻。 */
export function AdviceRulesForm({ initial }: { initial: AdviceRules }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [values, setValues] = useState(() => toText(initial));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  async function save() {
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/analytics/advice-rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(FIELDS.map(({ key }) => [key, Number(values[key])]))),
      });
      const json = await parseApiResponse(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "儲存失敗"));
      setFeedback({ tone: "success", message: "已儲存，建議已重新判斷" });
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "儲存失敗") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="mt-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={!hydrated || saving} className="min-w-0 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map(({ key, label, unit }) => (
            <label key={key} className="grid gap-1 text-sm font-semibold text-primary">
              {label}
              <span className="flex items-center gap-2 font-normal">
                <input
                  type="number" required min={1} max={key === "minSessions" ? MAX_SESSIONS : MAX_PERCENT} step={1} className="admin-input w-24"
                  value={values[key]} onChange={(event) => setValues((previous) => ({ ...previous, [key]: event.target.value }))}
                />
                {unit}
              </span>
              <span className="text-xs font-normal text-base-300">預設 {DEFAULT_ADVICE_RULES[key]}</span>
            </label>
          ))}
        </div>
        {feedback ? <AdminFeedback {...feedback} /> : null}
        <Button type="submit">{saving ? "儲存中..." : "儲存門檻"}</Button>
      </fieldset>
    </form>
  );
}
