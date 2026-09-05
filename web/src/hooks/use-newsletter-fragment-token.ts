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

    /** Consumes a token delivered by a same-document fragment navigation. */
    const handleHashChange = () => {
      const nextToken = consumeCurrentFragment();
      capturedTokenRef.current = nextToken;
      if (active) setToken(nextToken);
    };
    window.addEventListener("hashchange", handleHashChange, { capture: true });

    return () => {
      active = false;
      window.removeEventListener("hashchange", handleHashChange, { capture: true });
    };
  }, []);

  return token;
}
