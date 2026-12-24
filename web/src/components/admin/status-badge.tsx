import type { ReactNode } from "react";

const TONES = {
  neutral: "border-line bg-base-100 text-base-600",
  success: "border-success-line bg-success-soft text-success",
  warning: "border-warning-line bg-warning-soft text-warning",
  danger: "border-danger-line bg-danger-soft text-danger",
  info: "border-info-line bg-info-soft text-info",
};

export type StatusTone = keyof typeof TONES;

/** 後台狀態標籤；文字必須能單獨說明狀態，顏色只作輔助。 */
export function StatusBadge({ tone = "neutral", children }: { tone?: StatusTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  );
}
