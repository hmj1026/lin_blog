import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { toolDraftUseCases, toolsUseCases } from "@/modules/tools";
import { toolErrors } from "../errors";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.detail_failed", async () => {
    const { id } = await context.params;
    const tool = await toolsUseCases.getAdmin(id);
    if (!tool) return jsonError("工具不存在", 404);
    const draft = await toolDraftUseCases.get(id);
    const publicRevision = await toolDraftUseCases.publicRevision(id);
    return jsonOk({ ...tool, draft, publicRevision });
  }, toolErrors);
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.delete_failed", async () => {
    const { id } = await context.params;
    await toolsUseCases.remove(id);
    revalidatePublicContent("tool.deleted");
    await recordAuditEventSafely({ action: "tool.deleted", resourceType: "tool", resourceId: id, summary: {} });
    return jsonOk({ ok: true });
  }, toolErrors);
}
