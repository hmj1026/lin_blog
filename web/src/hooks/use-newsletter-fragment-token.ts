"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 在 client 掛載及同頁 hash 導覽時讀取 Newsletter token fragment，並立刻以
 * replaceState 從網址列與後續導覽歷史移除。`undefined` 表示尚未讀取，`null`
 * 表示缺少 token。
 */
export function useNewsletterFragmentToken(): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const capturedTokenRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    /** Reads and removes the current fragment before returning its validated token. */
    const consumeCurrentFragment = () => {
      const fragment = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
      // 避開第三方 analytics 對 history instance 的包裝，防止它在清除前讀到 token。
      History.prototype.replaceState.call(
        window.history,
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`
      );
      return fragment && fragment.length <= 512 ? fragment : null;
    };

    if (capturedTokenRef.current === undefined) {
      capturedTokenRef.current = consumeCurrentFragment();
    }
    let active = true;
    queueMicrotask(() => {
      if (active) setToken(capturedTokenRef.current ?? null);
    });

    /**
     * 同頁 fragment 導覽會先觸發 popstate 再觸發 hashchange；兩者都以 capture 處理，
     * 讓 token 在第三方 analytics 的監聽器讀取網址前移除。已清除時不覆寫現有 token。
     */
    const handleFragmentNavigation = () => {
      if (!window.location.hash) return;
      const nextToken = consumeCurrentFragment();
      capturedTokenRef.current = nextToken;
      if (active) setToken(nextToken);
    };
    window.addEventListener("popstate", handleFragmentNavigation, { capture: true });
    window.addEventListener("hashchange", handleFragmentNavigation, { capture: true });

    return () => {
      active = false;
      window.removeEventListener("popstate", handleFragmentNavigation, { capture: true });
      window.removeEventListener("hashchange", handleFragmentNavigation, { capture: true });
    };
  }, []);

  return token;
}
