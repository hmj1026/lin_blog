"use client";

import { useEffect, useRef, type ReactNode } from "react";

type AppliedFiltersProps = {
  /** 目前條件；改變代表導覽已完成。 */
  current: string;
  children: ReactNode;
};

/** 已套用的條件；取消後該連結消失，焦點落到 body 時移回這個區域。 */
export function AppliedFilters({ current, children }: AppliedFiltersProps) {
  const region = useRef<HTMLDivElement>(null);
  const clicked = useRef(false);

  useEffect(() => {
    if (clicked.current && document.activeElement === document.body) region.current?.focus({ preventScroll: true });
    clicked.current = false;
  }, [current]);

  return (
    <div
      ref={region}
      role="group"
      aria-label="已套用的條件"
      tabIndex={-1}
      onClick={() => { clicked.current = true; }}
      className="flex flex-wrap items-center gap-2 text-sm"
    >
      {children}
    </div>
  );
}
