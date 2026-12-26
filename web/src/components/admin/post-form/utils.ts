import { formatTaipeiDateTime, parseTaipeiDateTimeInput } from "@/lib/format";
import type { ApiResponse } from "./types";

export function slugify(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function parseJson<T>(res: Response): Promise<ApiResponse<T>> {
  const json = (await res.json()) as ApiResponse<T>;
  return json;
}

/** `datetime-local` 欄位的時間是否晚於現在；空白或格式不正確時為 false。 */
export function isFutureTime(value: string): boolean {
  return parseTaipeiDateTimeInput(value).getTime() > Date.now();
}

/** 發布時間的預覽（台北時間）。 */
export function formatPreviewTime(date: Date, timeFormat: "24h" | "12h"): string {
  const text = formatTaipeiDateTime(date);
  if (timeFormat === "24h") return text;
  const hours = Number(text.slice(11, 13));
  return `${text.slice(0, 11)}${String(hours % 12 || 12).padStart(2, "0")}${text.slice(13)} ${hours >= 12 ? "PM" : "AM"}`;
}

export async function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("圖片讀取失敗"));
      img.src = url;
    });
    return { width: img.width, height: img.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
