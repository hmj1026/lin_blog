import type { PublicTool } from "@/modules/tools/client";

/** 卡片上的圖樣；名稱與介紹在卡片文字裡，這裡對螢幕閱讀器隱藏。 */
export function ToolPreview({ preview }: { preview: PublicTool["preview"] }) {
  return (
    <div className="tool-preview" aria-hidden="true">
      <div className="tool-preview-sheet">
        {"value" in preview ? (
          <>
            <span>{preview.label}</span>
            <strong>{preview.value}<small>{preview.unit}</small></strong>
            {preview.rows.map((row) => <p className="tool-preview-row" key={row.label}><span>{row.label}</span><b>{row.value}</b></p>)}
          </>
        ) : "items" in preview
          ? preview.items.map((item, index) => <p className="tool-preview-check" key={index}><span>{item}</span></p>)
          : preview.lines.map((line, index) => <p className="tool-preview-line" key={index}>{line}</p>)}
      </div>
    </div>
  );
}
