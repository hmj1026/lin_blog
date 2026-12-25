"use client";

import { usePathname } from "next/navigation";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useHydrated } from "./use-hydrated";

/** 手機選單的開關：換頁後自動收起，Escape 關閉後焦點回到開啟按鈕。 */
export function useMobileMenu() {
  const pathname = usePathname();
  // 記下開啟選單時的路徑：換頁後路徑不同，選單自然收起
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === pathname;
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  // hydration 前點擊沒有作用，按鈕在此之前維持停用
  const ready = useHydrated();

  return {
    ready,
    pathname,
    open,
    menuId,
    buttonRef,
    toggle: () => setOpenedAt(open ? null : pathname),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !open) return;
      setOpenedAt(null);
      buttonRef.current?.focus();
    },
  };
}
