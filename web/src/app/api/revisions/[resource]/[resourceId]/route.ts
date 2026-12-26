import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { privateNoStore } from "@/lib/server/private-no-store";
import { isRevisionResource, revisionsUseCases } from "@/modules/revisions";

type Context = { params: Promise<{ resource: string; resourceId: string }> };

export const dynamic = "force-dynamic";

/** 列出項目的變更紀錄，不含內容。 */
export async function GET(request: Request, context: Context) {
  const { resource, resourceId } = await context.params;
  if (!isRevisionResource(resource)) return privateNoStore(jsonError("不支援的項目類型", 404));
  return guardedRoute(request, { any: [revisionsUseCases.getResourcePolicy(resource).permission].flat() }, "admin.revisions.list_failed", async () => {
    return jsonOk(await revisionsUseCases.listRevisions(resource, resourceId));
  });
}
