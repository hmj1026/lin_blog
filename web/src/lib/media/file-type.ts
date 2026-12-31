/**
 * 上傳檔案的類型規則。檔案由本站來源提供，能被瀏覽器當成網頁解讀的類型
 * 不可直接開啟。
 */

/** 裁切原圖的大小上限；連同裁切結果須小於 next.config.mjs 與 Nginx 的 32MB 請求上限。 */
export const MAX_SOURCE_SIZE_MB = 20;

const MIME_TOKEN = /^[!#$%&'*+.^_`|~0-9a-z-]+\/[!#$%&'*+.^_`|~0-9a-z-]+$/;

/** 可由瀏覽器直接開啟的類型。 */
const INLINE_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif",
  "video/mp4", "video/webm", "video/quicktime", "audio/mpeg", "application/pdf",
]);

const SANDBOX_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
/** 直接開啟影音時，瀏覽器的播放頁要能讀取同一網址；不可加 allow-scripts。 */
const PLAYABLE_CSP = "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox allow-same-origin";

/** 轉小寫並去掉參數；格式不符時回傳 null。 */
export function normalizeMimeType(value: string | null | undefined): string | null {
  const type = (value ?? "").split(";")[0].trim().toLowerCase();
  return MIME_TOKEN.test(type) ? type : null;
}

export function isAcceptedUploadType(type: string) {
  return /^(image|video|audio)\//.test(type) || type === "application/pdf";
}

/** 可保留原圖並重新裁切的類型：GIF 裁切會失去動畫；SVG 可內含指令碼，不以本站網址載入後台。 */
export function isRecroppable(type: string) {
  return type.startsWith("image/") && type !== "image/gif" && type !== "image/svg+xml";
}

/** 可縮小並轉為 WebP 的點陣圖；GIF 會失去動畫，SVG 不需縮小。 */
export function isResizable(type: string) {
  return /^image\/(?:jpe?g|png|webp|avif)$/.test(type);
}

/** 依實際送出的類型決定回應標頭。 */
export function fileResponseHeaders(rawType: string | null | undefined): Record<string, string> {
  const type = normalizeMimeType(rawType);
  const inline = type !== null && INLINE_TYPES.has(type);
  // SVG 保留類型讓 <img> 仍能顯示；其他 XML 類與非媒體類型一律當成位元組
  const keepType = inline || type === "image/svg+xml"
    || (type !== null && /^(image|video|audio)\//.test(type) && !/[/+]xml$/.test(type));
  return {
    "Content-Type": keepType ? type! : "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    ...(inline ? {} : { "Content-Disposition": 'attachment; filename="download"' }),
    // 內建 PDF 檢視器在沙箱中無法運作
    ...(type === "application/pdf" ? {} : {
      "Content-Security-Policy": inline && /^(video|audio)\//.test(type) ? PLAYABLE_CSP : SANDBOX_CSP,
    }),
  };
}
