import { handleApiError, jsonOk } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { readJsonObject } from "@/lib/server/read-json";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { recordAuditEventSafely, changedFieldNames } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function PUT(request: Request) {
  const authError = await requireAdminMutation(request, "settings:manage");
  if (authError) return authError;

  try {
    const data = await readJsonObject(request);
    const updated = await siteSettingsUseCases.updateAboutContent(data, await revisionContext());
    revalidatePublicContent("settings.about_updated");
    await recordAuditEventSafely({ action: "settings.about_updated", resourceType: "site-settings", resourceId: "default", summary: { changedFields: changedFieldNames(data) } });
    return jsonOk(updated);
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
