"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { TrackingGuard } from "@/components/tracking-guard";
import { isNoTrackingPath } from "@/lib/tracking-marker";

// 延遲加載 AnalyticsProvider 到 hydration 後
// 避免 GA/GTM/FB Pixel 阻塞初始 bundle
const AnalyticsProvider = dynamic(
  () => import("./analytics-provider").then((m) => m.AnalyticsProvider),
  { ssr: false }
);

/**
 * 全站追蹤守門：由根版面統一依 `isNoTrackingPath` 決定是否載入第三方追蹤，
 * 並在站內換頁進入不追蹤頁時自動以 `TrackingGuard` 隱藏內容並整頁重載清除腳本。
 */
export function AnalyticsLoader({ children }: { children?: ReactNode }) {
  const pathname = usePathname();
  if (isNoTrackingPath(pathname)) {
    return <TrackingGuard>{children}</TrackingGuard>;
  }
  return (
    <>
      {children}
      <AnalyticsProvider />
    </>
  );
}
