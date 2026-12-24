"use client";

import type { SyntheticEvent } from "react";
import { useHydrated } from "@/hooks/use-hydrated";

/** 在擷取階段攔下事件，預覽中的連結與表單都不離開目前頁面。 */
function block(event: SyntheticEvent) {
  if (event.type !== "submit" && !(event.target as Element).closest("a[href]")) return;
  event.preventDefault();
  event.stopPropagation();
}

export function PreviewFrame({ layout, children }: { layout: string; children: React.ReactNode }) {
  const hydrated = useHydrated();

  return (
    // 掛載完成前攔不到事件，整頁先停用互動
    <div className="min-h-screen" data-site-layout={layout.toLowerCase()} inert={!hydrated}
      onClickCapture={block} onAuxClickCapture={block} onSubmitCapture={block}>
      {children}
    </div>
  );
}
