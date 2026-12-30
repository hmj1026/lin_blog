import { useState } from "react";
import type { Size } from "@/lib/media/crop-geometry";

type Props = { size: Size; onChange(change: Partial<Size>): void };

/** 以原圖像素輸入裁切框的寬高；離開欄位或按 Enter 才套用。 */
export function CropSizeFields({ size, onChange }: Props) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <SizeField label="裁切寬度（px）" value={size.width} onCommit={(width) => onChange({ width })} />
      <SizeField label="裁切高度（px）" value={size.height} onCommit={(height) => onChange({ height })} />
    </div>
  );
}

function SizeField({ label, value, onCommit }: { label: string; value: number; onCommit(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const next = Math.round(Number(draft));
    setDraft(null);
    if (next > 0) onCommit(next);
  }

  return (
    <label className="grid min-w-0 gap-1">
      {label}
      <input type="number" inputMode="numeric" min={1} className="admin-input min-w-0" value={draft ?? Math.round(value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // 裁切視窗可能位於表單之中，Enter 不可送出外層表單
          event.preventDefault();
          event.stopPropagation();
          commit();
        }} />
    </label>
  );
}
