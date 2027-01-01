import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { toolDraftUseCases, toolsUseCases } from "@/modules/tools";
import { toolErrors } from "../../../errors";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.publish_failed", async () => {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    if (payload.publicRevision === undefined) {
      const tool = await toolsUseCases.getAdmin(id);
      if (tool && !tool.published) return jsonError("請提供公開版本");
    }
    const { actorId } = await revisionContext();
    const result = await toolDraftUseCases.publish(id, payload, actorId);
    revalidatePublicContent("tool.published");
    await recordAuditEventSafely({ action: "tool.published", resourceType: "tool", resourceId: id, summary: {} });
    return jsonOk(result);
  }, toolErrors);
}
