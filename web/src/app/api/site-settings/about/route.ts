import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { recordAuditEventSafely, changedFieldNames } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_settings.about.update_failed", async () => {
    const data = await readJsonObject(request);
    const updated = await siteSettingsUseCases.updateAboutContent(data, await revisionContext());
    revalidatePublicContent("settings.about_updated");
    await recordAuditEventSafely({ action: "settings.about_updated", resourceType: "site-settings", resourceId: "default", summary: { changedFields: changedFieldNames(data) } });
    return jsonOk(updated);
  });
}
