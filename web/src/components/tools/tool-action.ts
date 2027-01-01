import type { PublicTool } from "@/modules/tools/client";

export function toolAction(kind: PublicTool["kind"]) {
  if (kind === "CALCULATOR") return "開始試算";
  if (kind === "CHECKLIST") return "開始檢查";
  if (kind === "PROMPTS") return "複製指令";
  return "打開看看";
}
