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

const MARK_DURATION = 4000;

/**
 * 「看位置」的標示：深白深三層框，淺深色與照片上都看得見；疊在圖片上，不改版面，也沒有動畫。
 * 寫在這裡而不是版型的樣式表，訪客頁面不會載入。
 */
const MARK_STYLE = "[data-located]::after{content:\"\";position:absolute;z-index:30;inset:0;pointer-events:none;"
  // 桌機預覽會整頁縮小，框線隨預覽寬度加粗
  + "--mark:max(4px,.5vw);border:var(--mark) solid #111;border-radius:inherit;"
  + "box-shadow:inset 0 0 0 var(--mark) #fff,inset 0 0 0 calc(var(--mark)*2) #111}";

/**
 * 捲到版面圖片並回傳它，找不到時回傳 null；不是「看位置」的訊息回傳 undefined。
 * 只捲動預覽本身，scrollIntoView 會連外層的後台一起捲。
 */
function locate(event: MessageEvent) {
  const placement = readPreviewLocate(event);
  if (!placement) return undefined;
  const element = document.querySelector(`[data-placement="${placement}"]`);
  if (element) {
    // V9 的頁首固定在頂端，會蓋住圖片上緣
    const header = document.querySelector(".v9-header")?.getBoundingClientRect().height ?? 0;
    window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - header - 16);
  }
  sendPreviewLocated(placement, Boolean(element));
  return element;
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
    let marked: Element | null = null;
    let timer: number | undefined;
    const unmark = () => {
      window.clearTimeout(timer);
      marked?.removeAttribute("data-located");
    };
    const listener = (event: MessageEvent) => {
      const element = locate(event);
      if (element === undefined) return;
      unmark();
      if (!element) return;
      marked = element;
      element.setAttribute("data-located", "");
      timer = window.setTimeout(unmark, MARK_DURATION);
    };
    window.addEventListener("message", listener);
    sendPreviewReady();
    return () => {
      window.removeEventListener("message", listener);
      unmark();
    };
  }, []);

  return (
    // 掛載完成前攔不到事件，整頁先停用互動
    <div className={`min-h-screen ${selectable ? SELECTABLE : ""}`} data-site-layout={layout.toLowerCase()} inert={!hydrated}
      onClickCapture={selectable ? select : block} onAuxClickCapture={block} onSubmitCapture={block}>
      <style>{MARK_STYLE}</style>
      {children}
    </div>
  );
}
