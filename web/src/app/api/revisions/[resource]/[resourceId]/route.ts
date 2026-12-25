import { handleApiError, jsonError, jsonOk, requireAnyPermission } from "@/lib/api-utils";
import { privateNoStore } from "@/lib/server/private-no-store";
import { getRevisionHandler } from "@/lib/server/revisions";
import { isRevisionResource, revisionsUseCases } from "@/modules/revisions";

type Context = { params: Promise<{ resource: string; resourceId: string }> };

export const dynamic = "force-dynamic";

/** 列出項目的變更紀錄，不含內容。 */
export async function GET(_request: Request, context: Context) {
  const { resource, resourceId } = await context.params;
  if (!isRevisionResource(resource)) return jsonError("不支援的項目類型", 404);
  const denied = await requireAnyPermission([getRevisionHandler(resource).permission].flat());
  if (denied) return privateNoStore(denied);

  try {
    return privateNoStore(jsonOk(await revisionsUseCases.listRevisions(resource, resourceId)));
  } catch (error) {
    return privateNoStore(handleApiError(error));
  }
}
