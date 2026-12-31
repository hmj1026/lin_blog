import { DomUtils, parseDocument } from "htmlparser2";
import { publicEnv } from "@/env.public";
import { isUploadSrc, uploadSrcSet } from "@/lib/media/image-widths";
import { processHeadings, type TocItem } from "@/lib/utils/toc";

function isAbsoluteUrl(value: string) {
  return /^(https?:)?\/\//i.test(value) || /^(data|blob):/i.test(value);
}

export function resolveUploadUrl(value: string) {
  if (!value) return value;
  if (isAbsoluteUrl(value)) return value;

  const base = publicEnv.NEXT_PUBLIC_UPLOAD_BASE_URL;
  const normalizedPath = value.startsWith("/") ? value : `/${value}`;
  if (!base) return normalizedPath;
  return `${base.replace(/\/+$/, "")}${normalizedPath}`;
}

function rewriteImgSrc(html: string) {
  // 比對不可越過下一個 `<`，否則大量未結束的 `<img` 會讓耗時隨長度平方成長
  return html.replace(/(<img\b[^<>]*?\ssrc\s*=\s*)(["'])([^"'<>]*)(\2)/gi, (_match, prefix, quote, src) => {
    const resolved = resolveUploadUrl(src);
    return `${prefix}${quote}${resolved}${quote}`;
  });
}

export type ContentImageOptions = {
  /** 內文之前已有主圖時，第一張內文圖片也延後載入。 */
  lazyFirstImage?: boolean;
  /** 未設定寬度的圖片在各種螢幕上的顯示寬度。 */
  sizes?: string;
};

/**
 * 為內文中上傳的圖片補上可選尺寸與載入時機；只用於一般內文，且須在清理之後執行，
 * 使用者輸入的 srcset／sizes 仍會被清除。
 */
export function addImageSizes(html: string, {
  lazyFirstImage = false, sizes = "(min-width: 1024px) 680px, calc(100vw - 48px)",
}: ContentImageOptions = {}) {
  if (!html.includes("<img")) return html;
  const base = resolveUploadUrl("/").slice(0, -1);
  let result = "";
  let copiedTo = 0;
  DomUtils.getElementsByTagName("img", parseDocument(html, { withStartIndices: true })).forEach(({ attribs, startIndex }, index) => {
    const { src = "", width = "" } = attribs;
    if (startIndex === null || !src.startsWith(base) || !isUploadSrc(src.slice(base.length))) return;
    const shown = /^\d+(\.\d+)?$/.test(width) ? `(max-width: ${width}px) 100vw, ${width}px` : sizes;
    const loading = index > 0 || lazyFirstImage ? ' loading="lazy"' : "";
    const insertAt = startIndex + "<img".length;
    // 屬性放在 src 之前，瀏覽器才不會先下載原圖
    result += `${html.slice(copiedTo, insertAt)}${loading} decoding="async" sizes="${shown}" srcset="${uploadSrcSet(src)}"`;
    copiedTo = insertAt;
  });
  return result + html.slice(copiedTo);
}

/**
 * 處理文章 HTML 內容：補標題 ID（供目錄錨點）、重寫圖片路徑，兩種顯示模式共用。
 * 安全過濾不在此處——由 content-pipeline 的 prepareForRender 依模式決定是否重新消毒後才委派進來。
 *
 * @param html - 已消毒的文章 HTML
 * @returns { html: 處理後的 HTML 片段, tocItems: 目錄項目清單 }
 * 內部使用：本函式為 content-pipeline 的內部實作，頁面請改用 `@/lib/content-pipeline` 的 `prepareForRender`。
 */
export function prepareContent(html: string): {
  html: string;
  tocItems: TocItem[];
} {
  if (!html) return { html: "", tocItems: [] };

  const { html: withIds, items } = processHeadings(html);

  return { html: rewriteImgSrc(withIds), tocItems: items };
}
