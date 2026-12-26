import { guardedRoute } from "@/lib/server/guarded-route";
import { z, ZodError } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterAdministration, NewsletterConfigurationUnavailable } from "@/modules/newsletter";

// 公開快取不受影響：測試信結果只在後台顯示

export const dynamic = "force-dynamic";
const requestSchema = z.object({}).strict();

/** 只回傳受控錯誤，避免 provider／DB 值洩露。 */
const errors = {
  unexpectedMessage: "測試功能暫時無法使用",
  map(error: unknown) {
    if (error instanceof ZodError || error instanceof SyntaxError) return jsonError("測試信不接受自訂收件人或內容", 400);
    if (error instanceof NewsletterConfigurationUnavailable) return jsonError("請先開啟寄信並補齊設定", 409);
  },
};

/** 只讀設定齊備與相同配置的近期測試證據。 */
export async function GET(request: Request) {
  return guardedRoute(request, "subscribers:view", "newsletter.test_error", async () => {
    return jsonOk(await newsletterQueries.getAdministrationStatus());
  }, errors);
}

/** 只建立固定管理者測試工作，傳輸由 maintenance 執行。 */
export async function POST(request: Request) {
  return guardedRoute(request, "subscribers:send", "newsletter.test_error", async () => {
    requestSchema.parse(await request.json());
    const job = await newsletterAdministration.requestTest();
    await recordAuditEventSafely({ action: "newsletter.test_requested", resourceType: "newsletter-delivery", resourceId: job.id, summary: { status: job.status } });
    return jsonOk(job, { status: 202 });
  }, errors);
}
