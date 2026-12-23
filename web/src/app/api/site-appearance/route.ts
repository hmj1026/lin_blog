import { handleApiError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteAppearanceUseCases } from "@/modules/site-appearance";

/** PUT /api/site-appearance：切換啟用的版型。 */
export async function PUT(request: Request) {
  const denied = await requireAdminMutation(request, "settings:manage");
  if (denied) return denied;

  try {
    const { from, to } = await siteAppearanceUseCases.changeLayout(await readJsonObject(request));
    revalidatePublicContent("appearance.layout_changed");
    await recordAuditEventSafely({
      action: "appearance.layout_changed", resourceType: "site-appearance", resourceId: "default",
      summary: { fromLayout: from, toLayout: to },
    });
    return jsonOk({ layout: to });
  } catch (error) {
    return handleApiError(error);
  }
}
