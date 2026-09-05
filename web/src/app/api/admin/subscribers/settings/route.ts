import { ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { siteSettingsUseCases } from "@/modules/site-settings";

export const dynamic = "force-dynamic";

/** 設定結果不可由共用快取保存。 */
function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/** 設定相鄰錯誤只記錄固定代號，不記錄任意 payload 或 DB 例外。 */
function failure(error: unknown): Response {
  if (error instanceof ZodError || error instanceof SyntaxError) return noStore(jsonError("設定格式有誤，請確認後再試", 400));
  logger.error("newsletter.settings_error", { code: "UNEXPECTED_ERROR" });
  return noStore(jsonError("設定暫時無法使用，請稍後再試", 500));
}

/** GET /api/admin/subscribers/settings：查看 Newsletter 獨立開關。 */
export async function GET() {
  const denied = await requirePermission("subscribers:view");
  if (denied) return noStore(denied);
  try {
    return noStore(jsonOk(await siteSettingsUseCases.getNewsletterSettings()));
  } catch (error) {
    return failure(error);
  }
}

/** PATCH /api/admin/subscribers/settings：受權限及同源保護的 partial mutation。 */
export async function PATCH(request: Request) {
  const denied = await requirePermission("subscribers:configure");
  if (denied) return noStore(denied);
  const originError = requireSameOrigin(request);
  if (originError) return noStore(originError);
  try {
    const data = await request.json();
    const settings = await siteSettingsUseCases.updateNewsletterSettings(data);
    await recordAuditEventSafely({
      action: "newsletter.settings_updated", resourceType: "site-settings", resourceId: "default",
      summary: { changedFields: Object.keys(data) },
    });
    return noStore(jsonOk(settings));
  } catch (error) {
    return failure(error);
  }
}
