import type { CSSProperties } from "react";
import type { MobileImage } from "@/lib/media/image-widths";

/**
 * 固定比例的圖框在 640px 以下改用手機版圖片的比例（樣式在 globals.css），直式圖表的文字才不會被縮小。
 * 沒有手機版時不加任何屬性；沒有記錄尺寸時以 3:4 呈現。
 */
export function mobileFrame(mobile?: MobileImage) {
  if (!mobile) return {};
  const ratio = mobile.width ? `${mobile.width} / ${mobile.height}` : "3 / 4";
  return { "data-mobile-frame": "", style: { "--mobile-ratio": ratio } as CSSProperties };
}
