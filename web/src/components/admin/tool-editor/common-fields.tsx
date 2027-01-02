import type { Tool } from "@/modules/tools/client";
import { ToolField } from "./field";

export function CommonFields({ tool, updateContent }: {
  tool: Tool;
  updateContent: (patch: Record<string, unknown>) => void;
}) {
  const { name, summary, whenToUse } = tool.content;
  return (
    <>
      <ToolField name="name" label="名稱" value={name} maxLength={80}
        onChange={(value) => updateContent({ name: value })} />
      <ToolField name="summary" label="解決什麼問題" value={summary} maxLength={300} multiline
        onChange={(value) => updateContent({ summary: value })} />
      <ToolField name="whenToUse" label="什麼時候用" value={whenToUse} maxLength={300} multiline
        onChange={(value) => updateContent({ whenToUse: value })} />
    </>
  );
}
