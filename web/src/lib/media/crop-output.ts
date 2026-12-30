import type { Rect, Size } from "@/lib/media/crop-geometry";

export async function exportCrop(image: CanvasImageSource, source: Rect, size: Size, type: string) {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("無法建立畫布");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, size.width, size.height);
  const mime = type === "image/jpeg" ? type : "image/webp";
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, 0.92));
  if (!blob) throw new Error("無法輸出圖片");
  return blob;
}
