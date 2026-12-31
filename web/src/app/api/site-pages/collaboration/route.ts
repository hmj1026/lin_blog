import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { sitePagesQueries } from "@/lib/server-queries";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_pages.collaboration.list_failed", async () => {
    return jsonOk(await sitePagesQueries.getCollaboration());
  });
}

/** 儲存即公開；已有未發布的草稿時回 409。 */
export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_pages.collaboration.update_failed", async () => {
    const data = await readJsonObject(request);
    const { actorId } = await revisionContext();
    const { changedFields } = await pageDraftUseCases.publishDirect("collaboration", data, actorId);
    const action = "page.collaboration_updated";
    revalidatePublicContent(action);
    await recordAuditEventSafely({ action, resourceType: "site-page", resourceId: "collaboration", summary: { changedFields } });
    return jsonOk(await sitePagesQueries.getCollaboration());
  });
}
