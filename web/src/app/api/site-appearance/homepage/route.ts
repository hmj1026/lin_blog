import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { siteAppearanceQueries } from "@/lib/server-queries";

/** 一次儲存區塊與導覽，稽核只記錄異動的欄位名稱。 */
export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_appearance.homepage.update_failed", async () => {
    const payload = await readJsonObject(request);
    const before = await siteAppearanceQueries.getHomepage();
    const updated = await siteAppearanceUseCases.updateHomepage(payload, await revisionContext());
    const changedFields = (["sections", "navItems"] as const).filter(
      key => JSON.stringify(before[key]) !== JSON.stringify(updated[key])
    );
    const action = "appearance.homepage_updated";
    revalidatePublicContent(action);
    await recordAuditEventSafely({
      action, resourceType: "site-appearance", resourceId: "default", summary: { changedFields },
    });
    return jsonOk(updated);
  });
}
