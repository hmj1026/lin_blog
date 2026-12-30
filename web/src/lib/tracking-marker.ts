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

const CREDENTIAL_PATHS = ["/newsletter/confirm", "/newsletter/manage"];
const PRIVATE_PATHS = ["/contact", "/login"];

/**
 * 不載入第三方追蹤、且站內換頁進入時必須整頁重載清除已載入腳本的路徑（單一事實來源）。
 * 涵蓋帶憑證 fragment 的訂閱頁、個資表單、登入頁與所有後台頁面。
 */
export function isNoTrackingPath(pathname: string): boolean {
  return (
    CREDENTIAL_PATHS.includes(pathname) ||
    PRIVATE_PATHS.includes(pathname) ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

export function markTrackingLoaded(): void {
  window.__linBlogTracking = true;
}

const subscribe = () => () => {};

/** 站內換頁時第一次渲染就讀得到；伺服器與 hydration 一律視為沒有。 */
export function useTrackedDocument(): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(window.__linBlogTracking), () => false);
}

const STAFF_KEY = "lin-blog:staff-browser";

/** 瀏覽器可能停用儲存空間；此時視為一般訪客。 */
function withLocalStorage<T>(operation: (storage: Storage) => T): T | undefined {
  try {
    return operation(window.localStorage);
  } catch (error) {
    console.warn("無法存取瀏覽器儲存空間", error);
  }
}

/**
 * 標記這個瀏覽器登入過後台，前台據此不載入第三方追蹤。公開頁是共用快取，不能由伺服器判斷身分；
 * 登出時清除，工作階段過期但未登出時仍排除。
 */
export const markStaffBrowser = () => withLocalStorage((storage) => storage.setItem(STAFF_KEY, "1"));
export const clearStaffBrowser = () => withLocalStorage((storage) => storage.removeItem(STAFF_KEY));
export const isStaffBrowser = () => withLocalStorage((storage) => storage.getItem(STAFF_KEY)) === "1";
