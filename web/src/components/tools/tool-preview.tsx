import type { PublicTool } from "@/modules/tools/client";

export function ToolPreview({ tool }: { tool: PublicTool }) {
  const preview = tool.preview;
  return (
    <div className="tool-preview" aria-hidden="true">
      {preview && "value" in preview ? <><span>{preview.label}</span><strong>{preview.value}</strong></>
        : preview && "items" in preview ? <ul>{preview.items.map((item, index) => <li key={index}>{item}</li>)}</ul>
        : <span>{tool.content.summary}</span>}
    </div>
  );
}
