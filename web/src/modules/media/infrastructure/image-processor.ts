/**
 * 圖片處理模組
 *
 * 使用 Sharp 進行圖片壓縮和格式轉換，降低檔案大小和流量成本。
 */

import sharp from "sharp";
import { canResize } from "@/lib/media/image-widths";

/**
 * 圖片處理選項
 */
export interface ImageProcessorOptions {
  /** 是否啟用壓縮 */
  enabled: boolean;
  /** 圖片最大寬度（超過則縮小，不放大） */
  maxWidth: number;
  /** 壓縮品質 1-100 */
  quality: number;
}

/**
 * 圖片處理結果
 */
export interface ImageProcessResult {
  /** 處理後的 buffer */
  buffer: Buffer;
  /** 處理後的 MIME type */
  mimeType: string;
  /** 處理後的寬高；未處理時沒有 */
  width?: number;
  height?: number;
}

const shared = globalThis as { __imageQueue?: Promise<unknown> };

/** 主機記憶體有限：上傳壓縮與縮圖共用同一個佇列，整個程序同時只處理一張。 */
function runExclusive<T>(job: () => Promise<T>): Promise<T> {
  const result = (shared.__imageQueue ?? Promise.resolve()).then(job);
  // 前一張失敗由它的呼叫端處理，不影響後面的圖片
  shared.__imageQueue = Promise.allSettled([result]);
  return result;
}

/**
 * 支援壓縮的圖片 MIME types
 */
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

/**
 * 檢查是否為支援壓縮的圖片類型
 */
export function isSupportedImageType(mimeType: string): boolean {
  return SUPPORTED_IMAGE_TYPES.has(mimeType.toLowerCase());
}

/**
 * 處理圖片：壓縮、調整尺寸、轉換格式
 *
 * - 若壓縮關閉或非支援的圖片類型，直接回傳原始 buffer
 * - 自動調整尺寸（不放大）
 * - 輸出為 WebP 格式（更小的檔案大小）
 *
 * @param buffer - 原始圖片 buffer
 * @param mimeType - 原始 MIME type
 * @param options - 處理選項
 * @returns 處理後的結果
 */
export async function processImage(
  buffer: Buffer,
  mimeType: string,
  options: ImageProcessorOptions
): Promise<ImageProcessResult> {
  // 若壓縮關閉，直接回傳
  if (!options.enabled) {
    return { buffer, mimeType };
  }

  // 若非支援的圖片類型，直接回傳
  if (!isSupportedImageType(mimeType)) {
    return { buffer, mimeType };
  }

  try {
    // WebP 輸出會移除 EXIF，先轉正再依轉正後的寬度縮小。
    const { data, info } = await runExclusive(() => sharp(buffer)
      .autoOrient()
      .resize({ width: options.maxWidth, withoutEnlargement: true })
      .webp({ quality: options.quality })
      .toBuffer({ resolveWithObject: true }));

    return {
      buffer: data,
      mimeType: "image/webp",
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    // 處理失敗時回傳原始圖片，避免阻擋上傳
    console.warn("[ImageProcessor] 圖片處理失敗，使用原始檔案:", error);
    return { buffer, mimeType };
  }
}

const LOAD_TIMEOUT_MS = 30_000;

/** 讀取原圖；停住時放棄並中止讀取，否則佇列中其他圖片都無法處理。 */
async function loadWithTimeout(load: (signal: AbortSignal) => Promise<Buffer>) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error("讀取原圖逾時"));
      controller.abort();
    }, LOAD_TIMEOUT_MS);
  });
  try {
    return await Promise.race([load(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** 縮小為指定寬度的 WebP。動畫（會只剩第一格）與不適合縮小的圖片維持原圖。 */
export function resizeImage(load: (signal: AbortSignal) => Promise<Buffer>, width: number, quality: number) {
  return runExclusive(async () => {
    const source = await loadWithTimeout(load);
    const { autoOrient, pages = 1 } = await sharp(source).metadata();
    const original = { width: autoOrient.width, height: autoOrient.height };
    if (pages > 1 || !canResize(original, width)) return { ...original, resized: null };
    return { ...original, resized: await sharp(source).autoOrient().resize({ width }).webp({ quality }).toBuffer() };
  });
}
