import { guardedRoute } from "@/lib/server/guarded-route";
import { revisionContext } from "@/lib/server/revision-context";
import { ZodError } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { siteSettingsQueries } from "@/lib/server-queries";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteSettingsUseCases } from "@/modules/site-settings";

export const dynamic = "force-dynamic";

/** 設定相鄰錯誤只記錄固定代號，不記錄任意 payload 或 DB 例外。 */
const errors = {
  unexpectedMessage: "設定暫時無法使用，請稍後再試",
  map(error: unknown) {
    if (error instanceof ZodError || error instanceof SyntaxError) return jsonError("設定格式有誤，請確認後再試", 400);
  },
};

/** GET /api/admin/subscribers/settings：查看 Newsletter 獨立開關。 */
export async function GET(request: Request) {
  return guardedRoute(request, "subscribers:view", "newsletter.settings_error", async () => {
    return jsonOk(await siteSettingsQueries.getNewsletterSettings());
  }, errors);
}

/** PATCH /api/admin/subscribers/settings：受權限及同源保護的 partial mutation。 */
export async function PATCH(request: Request) {
  return guardedRoute(request, "subscribers:configure", "newsletter.settings_error", async () => {
    const data = await request.json();
    const settings = await siteSettingsUseCases.updateNewsletterSettings(data, await revisionContext());
    revalidatePublicContent("newsletter.settings_updated");
    await recordAuditEventSafely({
      action: "newsletter.settings_updated", resourceType: "site-settings", resourceId: "default",
      summary: { changedFields: Object.keys(data) },
    });
    return jsonOk(settings);
  }, errors);
}
