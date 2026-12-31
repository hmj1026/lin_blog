"use client";

import { useEffect, type MouseEvent, type SyntheticEvent } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  findPreviewTarget, readPreviewLocate, sendPreviewLocated, sendPreviewReady, sendPreviewSelection,
} from "@/lib/preview-selection";

/** 在擷取階段攔下事件，預覽中的連結與表單都不離開目前頁面。 */
function block(event: SyntheticEvent) {
  if (event.type !== "submit" && !(event.target as Element).closest("a[href]")) return;
  event.preventDefault();
  event.stopPropagation();
}

function select(event: MouseEvent) {
  const target = findPreviewTarget(event.target as Element);
  if (target) sendPreviewSelection(target);
  block(event);
}

/** 只捲動預覽本身：scrollIntoView 會連外層的後台一起捲。 */
function locate(event: MessageEvent) {
  const placement = readPreviewLocate(event);
  if (!placement) return;
  const element = document.querySelector(`[data-placement="${placement}"]`);
  if (element) window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 16);
  sendPreviewLocated(placement, Boolean(element));
}

/** 滑過可編輯的部分時顯示外框。 */
const SELECTABLE = [
  "[&_:is([data-home-section],header,footer)]:cursor-pointer",
  "[&_:is([data-home-section],header,footer):hover]:outline-2",
  "[&_:is([data-home-section],header,footer):hover]:-outline-offset-2",
  "[&_:is([data-home-section],header,footer):hover]:outline-brand",
].join(" ");

/** selectable 表示點選畫面上的區塊會通知編輯畫面。 */
export function PreviewFrame({ layout, selectable = false, children }: { layout: string; selectable?: boolean; children: React.ReactNode }) {
  const hydrated = useHydrated();

  useEffect(() => {
    window.addEventListener("message", locate);
    sendPreviewReady();
    return () => window.removeEventListener("message", locate);
  }, []);

  return (
    // 掛載完成前攔不到事件，整頁先停用互動
    <div className={`min-h-screen ${selectable ? SELECTABLE : ""}`} data-site-layout={layout.toLowerCase()} inert={!hydrated}
      onClickCapture={selectable ? select : block} onAuxClickCapture={block} onSubmitCapture={block}>
      {children}
    </div>
  );
}
