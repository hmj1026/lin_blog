import { z, ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { newsletterQueries } from "@/lib/server-queries";
import { privateNoStore } from "@/lib/server/private-no-store";
import { newsletterAdministration, NewsletterConfigurationUnavailable } from "@/modules/newsletter";

export const dynamic = "force-dynamic";
const requestSchema = z.object({}).strict();

/** 只回傳受控錯誤，避免 provider／DB 值洩露。 */
function failure(error: unknown) {
  if (error instanceof ZodError || error instanceof SyntaxError) return privateNoStore(jsonError("測試信不接受自訂收件人或內容", 400));
  if (error instanceof NewsletterConfigurationUnavailable) return privateNoStore(jsonError("請先開啟寄信並補齊設定", 409));
  logger.error("newsletter.test_error", { code: "UNEXPECTED_ERROR" });
  return privateNoStore(jsonError("測試功能暫時無法使用", 500));
}

/** 只讀設定齊備與相同配置的近期測試證據。 */
export async function GET() {
  const denied = await requirePermission("subscribers:view");
  if (denied) return privateNoStore(denied);
  try { return privateNoStore(jsonOk(await newsletterQueries.getAdministrationStatus())); }
  catch (error) { return failure(error); }
}

/** 只建立固定管理者測試工作，傳輸由 maintenance 執行。 */
export async function POST(request: Request) {
  const denied = await requirePermission("subscribers:send");
  if (denied) return privateNoStore(denied);
  const originError = requireSameOrigin(request);
  if (originError) return privateNoStore(originError);
  try {
    requestSchema.parse(await request.json());
    const job = await newsletterAdministration.requestTest();
    await recordAuditEventSafely({ action: "newsletter.test_requested", resourceType: "newsletter-delivery", resourceId: job.id, summary: { status: job.status } });
    return privateNoStore(jsonOk(job, { status: 202 }));
  } catch (error) { return failure(error); }
}
