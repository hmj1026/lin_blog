import { z, ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { newsletterRecovery, NewsletterRecoveryConflict } from "@/modules/newsletter";

export const dynamic = "force-dynamic";
const operationSchema = z.discriminatedUnion("action", [
  z.object({ id: z.string().min(1).max(100), action: z.literal("retry") }).strict(),
  z.object({ id: z.string().min(1).max(100), action: z.literal("close"), providerChecked: z.literal(true) }).strict(),
]);

/** 工作時間與狀態只供授權管理者查看。 */
function noStore(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

/** 不外洩資料庫或 provider 內容。 */
function failure(error: unknown) {
  if (error instanceof ZodError || error instanceof SyntaxError) return noStore(jsonError("請選擇工作與操作；結案前須確認已核對服務商紀錄", 400));
  if (error instanceof NewsletterRecoveryConflict) return noStore(jsonError("工作狀態或安全重試條件已改變，請重新整理", 409));
  logger.error("newsletter.recovery_error", { code: "UNEXPECTED_ERROR" });
  return noStore(jsonError("寄送核對暫時無法使用", 500));
}

/** 只回傳安全工作 DTO，不提供收件人或完整憑證。 */
export async function GET() {
  const denied = await requirePermission("subscribers:view");
  if (denied) return noStore(denied);
  try { return noStore(jsonOk(await newsletterRecovery.list())); }
  catch (error) { return failure(error); }
}

/** 同源、send 權限及交易內安全檢查保護每一筆操作。 */
export async function POST(request: Request) {
  const denied = await requirePermission("subscribers:send");
  if (denied) return noStore(denied);
  const originError = requireSameOrigin(request);
  if (originError) return noStore(originError);
  try {
    const data = operationSchema.parse(await request.json());
    const result = await newsletterRecovery.operate({ id: data.id, action: data.action });
    await recordAuditEventSafely({ action: data.action === "retry" ? "newsletter.delivery_retry_requested" : "newsletter.delivery_closed",
      resourceType: "newsletter-delivery", resourceId: result.id, summary: data.action === "close" ? { providerChecked: true } : { sameKey: true },
    });
    return noStore(jsonOk(result));
  } catch (error) { return failure(error); }
}
