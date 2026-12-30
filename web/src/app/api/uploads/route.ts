import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { NextRequest } from "next/server";
import { mediaUseCases } from "@/modules/media";
import type { CropSource } from "@/modules/media/application/use-cases";
import { mediaQueries } from "@/lib/server-queries";
import { toUploadListItemDto } from "@/modules/media/presentation/dto";
import { env } from "@/env";
import { logger } from "@/lib/logger";
import { MAX_SOURCE_SIZE_MB, isAcceptedUploadType, isRecroppable, normalizeMimeType } from "@/lib/media/file-type";

// 公開快取不受影響：新檔案尚未被任何內容引用

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 單檔大小上限 */
const MAX_FILE_SIZE_MB = env.UPLOAD_MAX_FILE_SIZE_MB;

/**
 * GET /api/uploads - 列出所有上傳檔案
 */
export async function GET(request: NextRequest) {
  return guardedRoute(request, "uploads:write", "admin.uploads.list_failed", async () => {
    const { searchParams } = new URL(request.url);
    const result = await mediaQueries.listUploadsPage({
      search: searchParams.get("q") ?? searchParams.get("search") ?? undefined,
      type: searchParams.get("type") ?? undefined,
      deleted: searchParams.get("deleted") === "true",
      missingAlt: searchParams.get("missingAlt") === "true" || undefined,
      page: Number(searchParams.get("page") ?? 1),
      pageSize: Number(searchParams.get("pageSize") ?? 20),
    });

    return jsonOk({ ...result, items: result.items.map(toUploadListItemDto) });
  });
}

/** 檢查檔案大小與類型；不合規則時回傳錯誤回應。 */
function checkFile(file: File, maxMb: number, accepts: (type: string) => boolean, typeMessage: string) {
  // 必須在讀取 arrayBuffer 前檢查大小，避免將過大檔案讀入記憶體
  if (file.size > maxMb * 1024 * 1024) {
    return { error: jsonError(`檔案過大，上限為 ${maxMb}MB`, 413) };
  }
  const mimeType = normalizeMimeType(file.type);
  return mimeType && accepts(mimeType) ? { mimeType } : { error: jsonError(typeMessage, 415) };
}

const isImage = (type: string) => type.startsWith("image/");
const toBuffer = async (file: File) => Buffer.from(await file.arrayBuffer());

/**
 * POST /api/uploads - 上傳檔案
 * 裁切後的圖片另附 `source`（原始檔）或 `sourceId`（重新裁切的既有圖片）。
 */
export async function POST(request: Request) {
  return guardedRoute(request, "uploads:write", "admin.uploads.create_failed", async () => {
    const formData = await request.formData().catch((error: unknown) => {
      logger.warn("uploads.form_data_failed", { error });
      return null;
    });
    if (!formData) return jsonError("請以 multipart/form-data 上傳檔案", 400);
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return jsonError("缺少檔案", 400);
    }

    const checked = checkFile(file, MAX_FILE_SIZE_MB, isAcceptedUploadType, "只接受圖片、影片、音訊與 PDF 檔案");
    if (checked.error) return checked.error;

    const original = formData.get("source");
    const sourceId = formData.get("sourceId");
    const cropped = original instanceof File || typeof sourceId === "string";
    if (cropped && !isImage(checked.mimeType)) return jsonError("只有圖片可以裁切", 415);

    let source: CropSource | undefined;
    if (typeof sourceId === "string") source = { uploadId: sourceId };
    else if (original instanceof File) {
      const checkedOriginal = checkFile(original, MAX_SOURCE_SIZE_MB, isRecroppable, "這種檔案不能保留為原圖");
      if (checkedOriginal.error) return checkedOriginal.error;
      source = { buffer: await toBuffer(original), mimeType: checkedOriginal.mimeType };
    }

    const result = await mediaUseCases.uploadFile({
      buffer: await toBuffer(file), mimeType: checked.mimeType, originalName: file.name, ...(source ? { source } : {}),
    });
    if (!result.ok && result.error === "source-not-found") return jsonError("原圖片已被刪除，請重新選圖", 404);
    if (!result.ok) {
      const status = result.retryable ? 503 : 500;
      return jsonError(`儲存失敗：${result.message}`, status);
    }

    return jsonOk({ id: result.id, src: result.src });
  });
}
