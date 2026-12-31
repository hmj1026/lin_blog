"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** 合作聯絡頁本身就是目的地，不再顯示合作區塊。 */
export function CtaSlot({ children }: { children: ReactNode }) {
  return /^\/contact(\/|$)/.test(usePathname()) ? null : children;
}
