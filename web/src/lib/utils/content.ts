import { publicEnv } from "@/env.public";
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
