import { createContext, useContext, type ChangeEvent } from "react";
import { Field } from "../field";

/** 16px：iOS 對更小的輸入框聚焦時會放大整頁。 */
export const inputClass = "admin-input min-h-11 w-full min-w-0 text-base";

/** 尚未通過上架條件的欄位。 */
export const InvalidFields = createContext<ReadonlySet<string>>(new Set());

export const problemId = (field: string) => `tool-problem-${field}`;

/** 把欄位標成錯誤，並以問題清單的文字作為說明。 */
export function useProblem(name: string) {
  const invalid = useContext(InvalidFields).has(name);
  return { invalid, describedBy: invalid ? problemId(name) : undefined };
}

export function focus(field: string) {
  const target = field === "items" || field === "prompts" ? `${field}-add` : field;
  document.getElementById(`tool-${target}`)?.focus();
}

export function ToolField({ name, label, value, onChange, multiline = false, maxLength, inputMode, hint }: {
  name: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
  inputMode?: "decimal";
}) {
  const { invalid, describedBy } = useProblem(name);
  const props = {
    id: `tool-${name}`,
    className: inputClass,
    value,
    maxLength,
    "aria-invalid": invalid || undefined,
    "aria-describedby": [hint && `tool-${name}-hint`, describedBy].filter(Boolean).join(" ") || undefined,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
  };
  return (
    <Field label={label} htmlFor={props.id}>
      {multiline ? <textarea {...props} rows={3} /> : <input {...props} inputMode={inputMode} />}
      {hint && <p id={`tool-${name}-hint`} className="text-sm text-base-300">{hint}</p>}
    </Field>
  );
}
