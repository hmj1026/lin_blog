import { z, ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { newsletterQueries } from "@/lib/server-queries";
import { privateNoStore } from "@/lib/server/private-no-store";
import { newsletterRecovery, NewsletterRecoveryConflict } from "@/modules/newsletter";

export const dynamic = "force-dynamic";
const operationSchema = z.discriminatedUnion("action", [
  z.object({ id: z.string().min(1).max(100), action: z.literal("retry") }).strict(),
  z.object({ id: z.string().min(1).max(100), action: z.literal("close"), providerChecked: z.literal(true) }).strict(),
]);

/** 不外洩資料庫或 provider 內容。 */
function failure(error: unknown) {
  if (error instanceof ZodError || error instanceof SyntaxError) return privateNoStore(jsonError("請選擇工作與操作；結案前須確認已核對服務商紀錄", 400));
  if (error instanceof NewsletterRecoveryConflict) return privateNoStore(jsonError("工作狀態或安全重試條件已改變，請重新整理", 409));
  logger.error("newsletter.recovery_error", { code: "UNEXPECTED_ERROR" });
  return privateNoStore(jsonError("寄送核對暫時無法使用", 500));
}

/** 只回傳安全工作 DTO，不提供收件人或完整憑證。 */
export async function GET() {
  const denied = await requirePermission("subscribers:view");
  if (denied) return privateNoStore(denied);
  try { return privateNoStore(jsonOk(await newsletterQueries.listRecoveryItems())); }
  catch (error) { return failure(error); }
}

/** 同源、send 權限及交易內安全檢查保護每一筆操作。 */
export async function POST(request: Request) {
  const denied = await requirePermission("subscribers:send");
  if (denied) return privateNoStore(denied);
  const originError = requireSameOrigin(request);
  if (originError) return privateNoStore(originError);
  try {
    const data = operationSchema.parse(await request.json());
    const result = await newsletterRecovery.operate({ id: data.id, action: data.action });
    await recordAuditEventSafely({ action: data.action === "retry" ? "newsletter.delivery_retry_requested" : "newsletter.delivery_closed",
      resourceType: "newsletter-delivery", resourceId: result.id, summary: data.action === "close" ? { providerChecked: true } : { sameKey: true },
    });
    return privateNoStore(jsonOk(result));
  } catch (error) { return failure(error); }
}
