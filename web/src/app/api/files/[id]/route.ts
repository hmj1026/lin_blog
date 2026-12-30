import { jsonError } from "@/lib/api-utils";
import { mediaUseCases } from "@/modules/media";
import { mediaQueries } from "@/lib/server-queries";
import { fileResponse } from "@/lib/server/file-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: Request, context: Context) {
  const { id } = await context.params;
  const upload = await mediaQueries.getUploadById(id);
  if (!upload || upload.deletedAt) {
    return jsonError("找不到檔案", 404);
  }
  if (upload.visibility !== "PUBLIC") {
    return jsonError("禁止存取", 403);
  }

  const result = await mediaUseCases.openFileStream(upload.storageKey);
  if (!result.ok) {
    return jsonError("找不到檔案", 404);
  }

  const response = fileResponse(result, upload.mimeType);
  response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return response;
}
