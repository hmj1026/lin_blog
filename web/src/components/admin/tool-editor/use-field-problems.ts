import { useState } from "react";
import { toolPublishProblems, type Tool, type ToolPublishProblem } from "@/modules/tools/client";
import type { Draft } from "../use-draft";

const valueAt = (tool: Tool, field: string) => JSON.stringify(
  field === "slug" ? tool.slug : field.split(".").reduce<unknown>(
    (value, key) => (value as Record<string, unknown> | undefined)?.[key], tool.content,
  ),
);

/** 要標紅的欄位問題；按過上架後，改好的欄位就移除提示。 */
export function useFieldProblems(tool: Tool, draft: Draft) {
  const [attempt, setAttempt] = useState<{ tool: Tool; problems: ToolPublishProblem[] } | null>(null);
  const live = attempt?.problems.length
    ? toolPublishProblems(tool).filter(({ field }) => attempt.problems.some((problem) => problem.field === field))
    : [];
  const rejected = draft.actionErrorField && draft.actionError
    ? [{ field: draft.actionErrorField, message: draft.actionError }] : [];
  // 伺服器的問題無法在畫面上重算，欄位改過就視為已處理
  const remote = [...draft.problems, ...rejected]
    .filter(({ field }) => !attempt || valueAt(tool, field) === valueAt(attempt.tool, field));
  const saving = draft.failureField && draft.failure ? [{ field: draft.failureField, message: draft.failure }] : [];
  const problems = live.length ? live : remote.length ? remote : saving;

  /** 上架前檢查畫面上的欄位；回傳第一個有問題的欄位。 */
  function check() {
    const found = toolPublishProblems(tool);
    setAttempt({ tool, problems: found });
    return found[0]?.field;
  }

  return { problems, check };
}
