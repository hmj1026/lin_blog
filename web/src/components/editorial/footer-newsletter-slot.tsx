"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** 文章與案例內頁已有訂閱表單；電子報確認與管理頁不可載入人機驗證。 */
const WITHOUT_FORM = /^\/(?:blog|cases)\/[^/]|^\/newsletter\//;

/** 每頁最多一個訂閱表單；不顯示時表單不掛載，也就不會載入第三方驗證程式。 */
export function FooterNewsletterSlot({ children }: { children: ReactNode }) {
  return WITHOUT_FORM.test(usePathname()) ? null : <div className="lg:max-w-md lg:justify-self-end">{children}</div>;
}
