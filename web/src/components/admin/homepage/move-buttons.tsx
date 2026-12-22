import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Props<T> = { name: string; items: T[]; index: number; onChange: (items: T[]) => void };

/** 讓鍵盤使用者能連續移動同一項並得知新位置。 */
export function MoveButtons<T>({ name, items, index, onChange }: Props<T>) {
  const group = useRef<HTMLSpanElement>(null);
  const focus = useRef<number | null>(null);
  const [announcement, announce] = useState("");

  useLayoutEffect(() => {
    if (focus.current === null) return;
    group.current?.querySelectorAll("button")[focus.current].focus();
    focus.current = null;
  }, [index]);

  /** 移至邊界時將焦點交給仍可操作的方向。 */
  function move(delta: number) {
    const next = index + delta;
    const copy = [...items];
    [copy[index], copy[next]] = [copy[next], copy[index]];
    focus.current = next === 0 || (delta > 0 && next < items.length - 1) ? 1 : 0;
    onChange(copy);
    announce(`${name}已移至第 ${next + 1} 位，共 ${items.length} 位`);
  }

  return (
    <span ref={group} className="inline-flex gap-2">
      <Button type="button" size="sm" variant="secondary" aria-label={`上移${name}`} disabled={index === 0} onClick={() => move(-1)}>上移</Button>
      <Button type="button" size="sm" variant="secondary" aria-label={`下移${name}`} disabled={index === items.length - 1} onClick={() => move(1)}>下移</Button>
      <span aria-live="polite" className="sr-only">{announcement}</span>
    </span>
  );
}
