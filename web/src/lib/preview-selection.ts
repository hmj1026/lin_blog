import { HOME_SECTION_LABELS, isPlacementKey, type HomeSectionKey } from "@/modules/site-appearance/client";

/** 草稿預覽中可以點選編輯的部分：首頁區塊，以及共用的頁首與頁尾。 */
export type PreviewTarget = HomeSectionKey | "header" | "footer";

const MESSAGE_TYPE = "homepage-preview:select";
const isTarget = (value: unknown): value is PreviewTarget =>
  typeof value === "string" && (value === "header" || value === "footer" || Object.hasOwn(HOME_SECTION_LABELS, value));

/** 點到的位置屬於哪個部分；按鈕等控制項在預覽中仍可操作，不算點選。 */
export function findPreviewTarget(element: Element): PreviewTarget | null {
  if (element.closest("button, input, select, textarea")) return null;
  const region = element.closest<HTMLElement>("[data-home-section], header, footer");
  const target = region?.dataset.homeSection ?? region?.localName;
  return isTarget(target) ? target : null;
}

/** 由預覽頁通知外層的編輯畫面；單獨開啟預覽頁時沒有外層，不送出。 */
export function sendPreviewSelection(target: PreviewTarget) {
  if (window.parent !== window) window.parent.postMessage({ type: MESSAGE_TYPE, target }, window.location.origin);
}

/** 只接受指定的預覽視窗以相同來源送出的點選。 */
export function readPreviewSelection(event: MessageEvent, preview: Window | null | undefined): PreviewTarget | null {
  if (!preview || event.source !== preview || event.origin !== window.location.origin) return null;
  const { type, target } = (event.data ?? {}) as { type?: unknown; target?: unknown };
  return type === MESSAGE_TYPE && isTarget(target) ? target : null;
}

/* 「看位置」：編輯畫面要求預覽捲到版面圖片；切換頁面由編輯畫面換網址。 */

const LOCATE = "homepage-preview:locate";
const LOCATED = "homepage-preview:located";
const READY = "homepage-preview:ready";

/** 版面圖片所在的預覽頁面。 */
export const PREVIEW_VIEWS = { home: "首頁", blog: "文章總覽", services: "服務項目", cases: "實戰案例", tools: "行銷工具箱", contact: "合作聯絡" } as const;
export type PreviewView = keyof typeof PREVIEW_VIEWS;
export const isPreviewView = (value: unknown): value is PreviewView => typeof value === "string" && Object.hasOwn(PREVIEW_VIEWS, value);

const isPlacement = (value: unknown): value is string => typeof value === "string" && isPlacementKey(value);

/** 只接受指定視窗以相同來源送出的訊息。 */
function dataFrom(event: MessageEvent, sender: Window | null | undefined) {
  if (!sender || event.source !== sender || event.origin !== window.location.origin) return null;
  return (event.data ?? {}) as { type?: unknown; placement?: unknown; found?: unknown };
}

export function sendPreviewLocate(preview: Window, placement: string): void {
  preview.postMessage({ type: LOCATE, placement }, window.location.origin);
}

/** 預覽頁收到的要求；只接受外層編輯畫面。 */
export function readPreviewLocate(event: MessageEvent): string | null {
  if (window.parent === window) return null;
  const data = dataFrom(event, window.parent);
  return data?.type === LOCATE && isPlacement(data.placement) ? data.placement : null;
}

function sendToEditor(message: object) {
  if (window.parent !== window) window.parent.postMessage(message, window.location.origin);
}

export const sendPreviewReady = () => sendToEditor({ type: READY });
export const sendPreviewLocated = (placement: string, found: boolean) => sendToEditor({ type: LOCATED, placement, found });

export type PreviewStatus = { type: "ready" } | { type: "located"; placement: string; found: boolean };

export function readPreviewStatus(event: MessageEvent, preview: Window | null | undefined): PreviewStatus | null {
  const data = dataFrom(event, preview);
  if (data?.type === READY) return { type: "ready" };
  if (data?.type !== LOCATED || !isPlacement(data.placement)) return null;
  return { type: "located", placement: data.placement, found: data.found === true };
}
