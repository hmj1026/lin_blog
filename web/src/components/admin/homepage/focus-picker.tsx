import { useId, type KeyboardEvent, type MouseEvent } from "react";
import { PlainButton } from "@/components/ui/button";

export type Focus = { x: number; y: number };
export const CENTER: Focus = { x: 50, y: 50 };

const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
const STEP = 5;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP],
};

/** 圖片裁切時要保留的位置：點選圖片、在圖片上按方向鍵，或直接輸入數字。 */
export function FocusPicker({ name, image, focus, onChange }: {
  name: string;
  /** 沒有可顯示的圖片時只留數字欄位。 */
  image?: string;
  focus: Focus;
  onChange: (focus: Focus) => void;
}) {
  const statusId = useId();

  function point(event: MouseEvent<HTMLButtonElement>) {
    // 鍵盤觸發的 click 沒有座標
    if (event.detail === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    onChange({ x: clamp((event.clientX - box.left) / box.width * 100), y: clamp((event.clientY - box.top) / box.height * 100) });
  }

  function nudge(event: KeyboardEvent) {
    const delta = ARROWS[event.key];
    if (!delta) return;
    event.preventDefault();
    onChange({ x: clamp(focus.x + delta[0]), y: clamp(focus.y + delta[1]) });
  }

  return (
    <div className="space-y-2">
      {/* 方向鍵與點選只改到圖上的標記，座標另外朗讀 */}
      <p id={statusId} aria-live="polite" className="sr-only">焦點：水平 {focus.x}，垂直 {focus.y}</p>
      {image && (
        <PlainButton type="button" aria-label={`設定${name}焦點（點選圖片，或用方向鍵微調）`} aria-describedby={statusId}
          onClick={point} onKeyDown={nudge}
          className="relative block w-full max-w-sm overflow-hidden rounded-lg border border-line">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="" className="block h-auto w-full" />
          <span aria-hidden="true" style={{ left: `${focus.x}%`, top: `${focus.y}%` }}
            className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface outline outline-2 outline-primary" />
        </PlainButton>
      )}
      <div className="grid max-w-sm grid-cols-2 gap-3">
        {([["x", "水平"], ["y", "垂直"]] as const).map(([axis, label]) => (
          <label key={axis}>{label}位置（0–100）
            <input type="number" min={0} max={100} step={1} value={focus[axis]}
              onChange={(event) => onChange({ ...focus, [axis]: clamp(Number(event.target.value)) })} />
          </label>
        ))}
      </div>
    </div>
  );
}
