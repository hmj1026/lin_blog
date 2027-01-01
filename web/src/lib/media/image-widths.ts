/** 上傳圖片提供的寬度；網址只接受這幾種，避免任意寬度佔用儲存空間。 */
export const IMAGE_WIDTHS = [480, 960, 1600] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

/** 讀取網址的 `w`；重複、格式不同或不在清單內時為 null。 */
export function parseImageWidth(values: string[]): ImageWidth | null {
  return values.length === 1 ? IMAGE_WIDTHS.find((width) => String(width) === values[0]) ?? null : null;
}

/** 縮圖的像素上限：在 1GB 主機上，單張轉檔增加的記憶體控制在約 200MB 內。 */
const MAX_SOURCE_PIXELS = 40_000_000;
const MAX_OUTPUT_PIXELS = 8_000_000;

/** 是否適合縮小為指定寬度；原圖較窄（不放大）或像素過多時提供原圖。 */
export function canResize(original: { width: number; height: number }, width: number) {
  return original.width > width
    && original.width * original.height <= MAX_SOURCE_PIXELS
    && (original.height * width ** 2) / original.width <= MAX_OUTPUT_PIXELS;
}

/** 本站上傳且沒有其他參數的檔案網址。 */
export const isUploadSrc = (src: string) => /^\/api\/files\/[\w-]+$/.test(src);

export const uploadSrcSet = (src: string) => IMAGE_WIDTHS.map((width) => `${src}?w=${width} ${width}w`).join(", ");

/** 手機版圖片在這個寬度以下取代內文圖片。 */
export const MOBILE_IMAGE_MEDIA = "(max-width: 640px)";

/** 手機版圖片；比例和桌機版不同，尺寸用來在載入前保留版面。 */
export type MobileImage = { src: string; width?: number; height?: number };

export const isImageDimension = (value = "") => /^[1-9]\d*$/.test(value);

/** 圖片是否設定數字寬度，包含小數。 */
export const hasImageWidth = (value = "") => /^\d+(\.\d+)?$/.test(value);

/** 讀取 `<img>` 的手機版屬性；只接受本站上傳檔。 */
export function readMobileImage(attribs: Record<string, string>): MobileImage | null {
  const src = attribs["data-mobile-src"] ?? "";
  if (!isUploadSrc(src)) return null;
  const { "data-mobile-width": width, "data-mobile-height": height } = attribs;
  return isImageDimension(width) && isImageDimension(height) ? { src, width: Number(width), height: Number(height) } : { src };
}
