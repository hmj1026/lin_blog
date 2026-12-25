import { handleApiError, jsonOk, jsonError, requirePermission } from "@/lib/api-utils";
import { mediaUseCases } from "@/modules/media";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { changedFieldNames, recordAuditEventSafely } from "@/lib/server/audit-safe";
import { readJsonObject } from "@/lib/server/read-json";
import { mediaMetadataSchema } from "@/lib/validations/media.schema";
import { toUploadListItemDto } from "@/modules/media/presentation/dto";

// 公開快取不受影響：仍被引用的檔案無法刪除；替代文字在選用時已複製到各欄位

type RouteContext = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

/**
 * GET /api/uploads/[id] - 取得刪除前的結構化引用摘要。
 * `view=metadata` 只讀媒體資料，供選圖時確認圖片仍存在。
 */
export async function GET(request: Request, context: RouteContext) {
  const authError = await requirePermission("uploads:write");
  if (authError) return authError;

  const { id } = await context.params;
  if (new URL(request.url).searchParams.get("view") === "metadata") {
    const upload = await mediaUseCases.getUploadById(id);
    if (!upload || upload.deletedAt) return jsonError("檔案不存在", 404);
    return jsonOk({ upload: toUploadListItemDto(upload) });
  }
  const impact = await mediaUseCases.getUploadDeletionImpact(id);
  if (!impact.ok) return jsonError("檔案不存在", 404);
  return jsonOk(impact);
}

/**
 * DELETE /api/uploads/[id] - 刪除檔案（軟刪除）
 */
export async function DELETE(request: Request, context: RouteContext) {
  const denied = await requireAdminMutation(request, "uploads:write");
  if (denied) return denied;

  const { id } = await context.params;

  const deleted = await mediaUseCases.softDeleteUpload(id);
  if (!deleted.ok && deleted.error === "referenced") {
    return jsonError(`檔案仍被引用：${deleted.references.map((reference) => reference.label).join("、")}`, 409);
  }
  if (!deleted.ok && deleted.error === "conflict") {
    return jsonError("刪除發生並行衝突，請重試", 409);
  }
  if (!deleted.ok) return jsonError("檔案不存在", 404);

  await recordAuditEventSafely({ action: "media.deleted", resourceType: "upload", resourceId: id, summary: {} });
  return jsonOk({ message: "檔案已刪除" });
}

/** PUT /api/uploads/[id] - 更新替代文字與圖片說明。 */
export async function PUT(request: Request, context: RouteContext) {
  const denied = await requireAdminMutation(request, "uploads:write");
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const data = mediaMetadataSchema.parse(await readJsonObject(request));
    const updated = await mediaUseCases.updateUploadMetadata(id, data);
    if (!updated.ok) return jsonError("檔案不存在", 404);
    await recordAuditEventSafely({
      action: "media.updated", resourceType: "upload", resourceId: id, summary: { changedFields: changedFieldNames(data) },
    });
    return jsonOk({ id });
  } catch (error) {
    return handleApiError(error);
  }
}

/** PATCH /api/uploads/[id] - 復原已刪除的檔案，原網址可再次開啟。 */
export async function PATCH(request: Request, context: RouteContext) {
  const denied = await requireAdminMutation(request, "uploads:write");
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const restored = await mediaUseCases.restoreUpload(id);
    if (!restored.ok) {
      return restored.error === "file-missing"
        ? jsonError("原始檔案已不存在，無法復原，請重新上傳", 409)
        : jsonError("找不到已刪除的檔案", 404);
    }
    await recordAuditEventSafely({ action: "media.restored", resourceType: "upload", resourceId: id, summary: {} });
    return jsonOk({ id });
  } catch (error) {
    return handleApiError(error);
  }
}
