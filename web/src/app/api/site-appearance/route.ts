import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteAppearanceUseCases } from "@/modules/site-appearance";

/** PUT /api/site-appearance：切換啟用的版型。 */
export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_appearance.update_failed", async () => {
    const { from, to } = await siteAppearanceUseCases.changeLayout(await readJsonObject(request), await revisionContext());
    revalidatePublicContent("appearance.layout_changed");
    await recordAuditEventSafely({
      action: "appearance.layout_changed", resourceType: "site-appearance", resourceId: "default",
      summary: { fromLayout: from, toLayout: to },
    });
    return jsonOk({ layout: to });
  });
}
