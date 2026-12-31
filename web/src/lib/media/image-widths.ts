/** 上傳圖片提供的寬度；網址只接受這幾種，避免任意寬度佔用儲存空間。 */
export const IMAGE_WIDTHS = [480, 960, 1600] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

/** 讀取網址的 `w`；重複、格式不同或不在清單內時為 null。 */
export function parseImageWidth(values: string[]): ImageWidth | null {
  return values.length === 1 ? IMAGE_WIDTHS.find((width) => String(width) === values[0]) ?? null : null;
}

/** 本站上傳且沒有其他參數的檔案網址。 */
export const isUploadSrc = (src: string) => /^\/api\/files\/[\w-]+$/.test(src);

export const uploadSrcSet = (src: string) => IMAGE_WIDTHS.map((width) => `${src}?w=${width} ${width}w`).join(", ");
