import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { publicPageSwitches } from "@/modules/site-appearance/client";
import { changedFields, toSnapshot } from "@/modules/revisions/fields";
import { siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";

/** 一次儲存區塊、導覽與頁面開關（未帶的開關不變），稽核只記錄異動的欄位名稱。 */
export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_appearance.homepage.update_failed", async () => {
    const payload = await readJsonObject(request);
    const [homepage, settings] = await Promise.all([siteAppearanceQueries.getHomepage(), siteSettingsQueries.getDefault()]);
    const before = { ...publicPageSwitches(settings), ...homepage };
    const updated = await siteAppearanceUseCases.updateHomepage(payload, await revisionContext());
    const changed = changedFields("homepage", toSnapshot("homepage", updated), toSnapshot("homepage", before));
    const action = "appearance.homepage_updated";
    revalidatePublicContent(action);
    await recordAuditEventSafely({
      action, resourceType: "site-appearance", resourceId: "default", summary: { changedFields: changed },
    });
    return jsonOk(updated);
  });
}
