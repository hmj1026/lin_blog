import { handleApiError, jsonOk, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { sitePagesQueries } from "@/lib/server-queries";
import { sitePagesUseCases } from "@/modules/site-pages";
import { changedFieldNames, recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET() {
  const authError = await requirePermission("settings:manage");
  if (authError) return authError;
  try {
    return jsonOk(await sitePagesQueries.getCollaboration());
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request) {
  const authError = await requireAdminMutation(request, "settings:manage");
  if (authError) return authError;
  try {
    const data = await readJsonObject(request);
    const updated = await sitePagesUseCases.updateCollaboration(data, await revisionContext());
    const action = "page.collaboration_updated";
    revalidatePublicContent(action);
    await recordAuditEventSafely({
      action,
      resourceType: "site-page",
      resourceId: "collaboration",
      summary: { changedFields: changedFieldNames(data).filter(key => Object.hasOwn(updated, key)) },
    });
    return jsonOk(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
