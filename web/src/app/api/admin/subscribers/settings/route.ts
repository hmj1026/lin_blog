import { revisionContext } from "@/lib/server/revision-context";
import { ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { siteSettingsQueries } from "@/lib/server-queries";
import { privateNoStore } from "@/lib/server/private-no-store";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteSettingsUseCases } from "@/modules/site-settings";

export const dynamic = "force-dynamic";

/** 設定相鄰錯誤只記錄固定代號，不記錄任意 payload 或 DB 例外。 */
function failure(error: unknown): Response {
  if (error instanceof ZodError || error instanceof SyntaxError) return privateNoStore(jsonError("設定格式有誤，請確認後再試", 400));
  logger.error("newsletter.settings_error", { code: "UNEXPECTED_ERROR" });
  return privateNoStore(jsonError("設定暫時無法使用，請稍後再試", 500));
}

/** GET /api/admin/subscribers/settings：查看 Newsletter 獨立開關。 */
export async function GET() {
  const denied = await requirePermission("subscribers:view");
  if (denied) return privateNoStore(denied);
  try {
    return privateNoStore(jsonOk(await siteSettingsQueries.getNewsletterSettings()));
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/admin/subscribers/settings：受權限及同源保護的 partial mutation。 */
export async function PATCH(request: Request) {
  const denied = await requireAdminMutation(request, "subscribers:configure");
  if (denied) return denied;
  try {
    const data = await request.json();
    const settings = await siteSettingsUseCases.updateNewsletterSettings(data, await revisionContext());
    revalidatePublicContent("newsletter.settings_updated");
    await recordAuditEventSafely({
      action: "newsletter.settings_updated", resourceType: "site-settings", resourceId: "default",
      summary: { changedFields: Object.keys(data) },
    });
    return privateNoStore(jsonOk(settings));
  } catch (error) {
    return failure(error);
  }
}
