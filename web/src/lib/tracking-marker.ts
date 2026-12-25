"use client";

import { useSyncExternalStore } from "react";

/**
 * 本站自己的標記：這份文件載入過第三方追蹤元件。腳本無法卸載，換頁後仍在執行。
 * 不以 `fbq`、`gtag` 是否存在判斷，瀏覽器擴充功能也會定義它們，會造成無限重新載入。
 */
declare global {
  interface Window {
    __linBlogTracking?: boolean;
  }
}

export function markTrackingLoaded(): void {
  window.__linBlogTracking = true;
}

const subscribe = () => () => {};

/** 站內換頁時第一次渲染就讀得到；伺服器與 hydration 一律視為沒有。 */
export function useTrackedDocument(): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(window.__linBlogTracking), () => false);
}
