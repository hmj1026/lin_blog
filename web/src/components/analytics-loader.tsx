"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

/** 網址 fragment 會帶有 Newsletter 憑證的頁面；不載入任何第三方追蹤腳本。 */
const CREDENTIAL_PATHS = ["/newsletter/confirm", "/newsletter/manage"];

// 延遲加載 AnalyticsProvider 到 hydration 後
// 避免 GA/GTM/FB Pixel 阻塞初始 bundle
const AnalyticsProvider = dynamic(
  () => import("./analytics-provider").then((m) => m.AnalyticsProvider),
  { ssr: false }
);

/**
 * 客戶端 Analytics 包裝組件
 * 用於在 layout.tsx（Server Component）中安全地延遲加載 Analytics
 */
export function AnalyticsLoader() {
  const pathname = usePathname();
  // 草稿預覽含未公開內容，且每次儲存都重新載入，不送第三方追蹤
  if (CREDENTIAL_PATHS.includes(pathname) || pathname.startsWith("/admin/preview/")) return null;
  return <AnalyticsProvider />;
}
