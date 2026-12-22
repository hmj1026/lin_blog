"use client";

import { useEffect } from "react";

export function PostViewTracker({ slug, source }: { slug: string; source: "frontend" | "preview" }) {
  useEffect(() => {
    if (!slug) return;
    void fetch("/api/analytics/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, source }),
      keepalive: true,
    }).catch((error: unknown) => console.warn("記錄文章瀏覽失敗", error));
  }, [slug, source]);

  return null;
}

