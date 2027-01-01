import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { toolsUseCases } from "@/modules/tools";
import { toolErrors } from "../../errors";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.unpublish_failed", async () => {
    const { id } = await context.params;
    await toolsUseCases.unpublish(id);
    revalidatePublicContent("tool.unpublished");
    await recordAuditEventSafely({ action: "tool.unpublished", resourceType: "tool", resourceId: id, summary: {} });
    return jsonOk(null);
  }, toolErrors);
}
