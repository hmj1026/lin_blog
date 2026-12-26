import { guardedRoute } from "@/lib/server/guarded-route";
import { z, ZodError } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterRecovery, NewsletterRecoveryConflict } from "@/modules/newsletter";

// 公開快取不受影響：寄送工作只在後台顯示

export const dynamic = "force-dynamic";
const operationSchema = z.discriminatedUnion("action", [
  z.object({ id: z.string().min(1).max(100), action: z.literal("retry") }).strict(),
  z.object({ id: z.string().min(1).max(100), action: z.literal("close"), providerChecked: z.literal(true) }).strict(),
]);

/** 不外洩資料庫或 provider 內容。 */
const errors = {
  unexpectedMessage: "寄送核對暫時無法使用",
  map(error: unknown) {
    if (error instanceof ZodError || error instanceof SyntaxError) return jsonError("請選擇工作與操作；結案前須確認已核對服務商紀錄", 400);
    if (error instanceof NewsletterRecoveryConflict) return jsonError("工作狀態或安全重試條件已改變，請重新整理", 409);
  },
};

/** 只回傳安全工作 DTO，不提供收件人或完整憑證。 */
export async function GET(request: Request) {
  return guardedRoute(request, "subscribers:view", "newsletter.recovery_error", async () => {
    return jsonOk(await newsletterQueries.listRecoveryItems());
  }, errors);
}

/** 同源、send 權限及交易內安全檢查保護每一筆操作。 */
export async function POST(request: Request) {
  return guardedRoute(request, "subscribers:send", "newsletter.recovery_error", async () => {
    const data = operationSchema.parse(await request.json());
    const result = await newsletterRecovery.operate({ id: data.id, action: data.action });
    await recordAuditEventSafely({ action: data.action === "retry" ? "newsletter.delivery_retry_requested" : "newsletter.delivery_closed",
      resourceType: "newsletter-delivery", resourceId: result.id, summary: data.action === "close" ? { providerChecked: true } : { sameKey: true },
    });
    return jsonOk(result);
  }, errors);
}
