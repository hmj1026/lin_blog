import { jsonError } from "@/lib/api-utils";
import { fileResponse } from "@/lib/server/file-response";
import { guardedRoute } from "@/lib/server/guarded-route";
import { mediaUseCases } from "@/modules/media";

type RouteContext = { params: Promise<{ id: string }> };

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/uploads/[id]/source - 重新裁切用的原圖。
 * 原圖可能含裁掉的畫面與拍攝資訊，只有可上傳媒體的人能讀取。
 */
export async function GET(request: Request, context: RouteContext) {
  return guardedRoute(request, "uploads:write", "admin.uploads.source_failed", async () => {
    const { id } = await context.params;
    const source = await mediaUseCases.openCropSource(id);
    if (!source.ok) return jsonError("這張圖片無法重新裁切（檔案不存在，或為 GIF、SVG），請重新上傳", 404);
    return fileResponse(source, source.mimeType, request.signal);
  });
}
