import { HOME_SECTION_LABELS, type HomeSectionKey } from "@/modules/site-appearance/client";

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
