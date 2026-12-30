"use client";

import { useEffect } from "react";

/**
 * 這次瀏覽的上一頁與網址參數。站內換頁不會更新 `document.referrer`，
 * 不是最初開啟的那一頁就算站內，避免整段造訪都記成最初的外部來源。
 */
function currentVisit() {
  const [entry] = performance.getEntriesByType("navigation");
  const landed = !entry || new URL(entry.name, location.href).pathname === location.pathname;
  return landed
    ? { referrer: document.referrer, search: location.search }
    : { referrer: location.origin, search: "" };
}

export function PostViewTracker({ slug, source }: { slug: string; source: "frontend" | "preview" }) {
  useEffect(() => {
    if (!slug) return;
    void fetch("/api/analytics/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, source, ...currentVisit() }),
      keepalive: true,
    }).catch((error: unknown) => console.warn("記錄文章瀏覽失敗", error));
  }, [slug, source]);

  return null;
}

