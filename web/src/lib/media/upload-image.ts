import { getApiErrorMessage, parseApiResponse } from "@/lib/api-client";
import { exportCrop } from "@/lib/media/crop-output";
import { MAX_SOURCE_SIZE_MB, isRecroppable } from "@/lib/media/file-type";
import type { UploadResult } from "@/lib/media/media-insert";

type UploadApiResponse = {
  success: boolean;
  data?: { src: string };
  message?: string;
};

/**
 * Single source of truth for the `/api/uploads` call. Uploads a blob and
 * returns its relative URL. Throws on any failure so callers never mutate
 * editor content on a failed upload.
 */
export async function uploadImageBlob(blob: Blob, fileName: string): Promise<UploadResult> {
  return postImage(imageForm(blob, fileName));
}

/** 要裁切的檔案；uploadId 表示重新裁切既有圖片，file 為其原圖。 */
export type CropTarget = { file: File; uploadId?: string };

/** 上傳裁切結果並保留原圖，之後可從原圖重新裁切。 */
export async function uploadCroppedImage(image: Blob, { file, uploadId }: CropTarget): Promise<UploadResult> {
  const form = imageForm(image, file.name);
  if (uploadId) form.append("sourceId", uploadId);
  // 不能留作原圖的檔案（SVG、認不出類型）仍可上傳裁切結果
  else if (isRecroppable(file.type)) form.append("source", await fitSource(file));
  return postImage(form);
}

/** 原圖超過上限時，以原尺寸重新壓縮，不讓整次上傳失敗。 */
async function fitSource(file: File): Promise<File> {
  if (file.size <= MAX_SOURCE_SIZE_MB * 1024 * 1024) return file;
  const image = await createImageBitmap(file);
  try {
    const size = { width: image.width, height: image.height };
    const blob = await exportCrop(image, { x: 0, y: 0, ...size }, size, file.type);
    return new File([blob], file.name, { type: blob.type });
  } finally {
    image.close();
  }
}

/** 從圖片網址取得媒體 ID；站外圖片回傳 null。 */
export function uploadIdFromSrc(src: string) {
  return /^\/api\/files\/([\w-]+)$/.exec(src)?.[1] ?? null;
}

/** 讀取既有圖片的原圖，供重新裁切。 */
export async function loadCropTarget(uploadId: string): Promise<CropTarget> {
  const response = await fetch(`/api/uploads/${uploadId}/source`, { cache: "no-store" });
  if (!response.ok) throw new Error(getApiErrorMessage(await parseApiResponse(response), "無法讀取原圖"));
  const blob = await response.blob();
  return { uploadId, file: new File([blob], uploadId, { type: blob.type }) };
}

function imageForm(blob: Blob, fileName: string) {
  const form = new FormData();
  form.append("file", new File([blob], fileName, { type: blob.type || "image/jpeg" }));
  return form;
}

async function postImage(form: FormData): Promise<UploadResult> {
  const res = await fetch("/api/uploads", { method: "POST", body: form });
  const json = (await res.json()) as UploadApiResponse;

  if (!res.ok || !json.success || !json.data?.src) {
    throw new Error(json.message || "上傳失敗");
  }

  return { src: json.data.src };
}

export function needsCrop(file: Blob) {
  return file.type !== "image/gif";
}
