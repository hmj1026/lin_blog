import { jsonError } from "@/lib/api-utils";
import { mediaUseCases } from "@/modules/media";
import { mediaQueries } from "@/lib/server-queries";
import { fileResponse } from "@/lib/server/file-response";
import { parseImageWidth } from "@/lib/media/image-widths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(req: Request, context: Context) {
  const { id } = await context.params;
  const requested = new URL(req.url).searchParams.getAll("w");
  const width = parseImageWidth(requested);
  if (requested.length > 0 && !width) return jsonError("不提供這個圖片寬度", 400);

  const upload = await mediaQueries.getUploadById(id);
  if (!upload || upload.deletedAt) {
    return jsonError("找不到檔案", 404);
  }
  if (upload.visibility !== "PUBLIC") {
    return jsonError("禁止存取", 403);
  }

  const result = width
    ? await mediaUseCases.openImage(upload, width)
    : { ...await mediaUseCases.openFileStream(upload.storageKey), degraded: false };
  if (!result.ok) {
    return jsonError("找不到檔案", 404);
  }

  const response = fileResponse(result, upload.mimeType, req.signal);
  // 暫時以原圖代替時不可長期快取，否則之後不會再取得縮小的圖片
  response.headers.set("Cache-Control", result.degraded ? "public, max-age=300" : "public, max-age=31536000, immutable");
  return response;
}
