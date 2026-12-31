"use client";

import { useState, type ReactNode } from "react";
import { ContentImage } from "@/components/content-image";
import { isSiteImage } from "@/lib/frontend/site-identity";

/** 失敗狀態只適用於目前網址，更換圖片時重新載入。 */
export function IdentityImage({ src, alt, children }: {
  src?: string | null;
  alt: string;
  children?: ReactNode;
}) {
  const [failed, setFailed] = useState<string>();
  if (!src || !isSiteImage(src) || failed === src) return children ?? null;
  return (
    <ContentImage key={src} src={src} alt={alt} width={40} height={40} sizes="40px"
      className="size-10 shrink-0 rounded-full bg-white object-contain ring-1 ring-black/10 dark:ring-white/30"
      onError={() => setFailed(src)} />
  );
}
