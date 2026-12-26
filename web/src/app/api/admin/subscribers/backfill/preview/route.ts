import { guardedRoute } from "@/lib/server/guarded-route";
import { z, ZodError } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterBackfillPreview, NewsletterPreviewExpired } from "@/modules/newsletter";

// 公開快取不受影響：補寄預覽只在後台顯示

export const dynamic = "force-dynamic";
const emptyRequest = z.object({}).strict();
const previewId = z.string().min(1).max(100);

/** 只回覆固定錯誤，不洩漏候選資料。 */
const errors = {
  unexpectedMessage: "預覽暫時無法完成，請重新嘗試",
  map(error: unknown) {
    if (error instanceof ZodError || error instanceof SyntaxError) return jsonError("預覽範圍由伺服器產生，不能指定名單或截止時間", 400);
    if (error instanceof NewsletterPreviewExpired) return jsonError("預覽已失效，請重新產生", 409);
  },
};

/** 讀取既有快照並呈現目前 readiness；候選範圍不會擴張。 */
export async function GET(request: Request) {
  return guardedRoute(request, "subscribers:view", "newsletter.preview_error", async () => {
    return jsonOk(await newsletterQueries.getBackfillPreview(previewId.parse(new URL(request.url).searchParams.get("id"))));
  }, errors);
}

/** 只保存預覽，不簽發憑證、不建立可執行批次。 */
export async function POST(request: Request) {
  return guardedRoute(request, "subscribers:send", "newsletter.preview_error", async () => {
    emptyRequest.parse(await request.json());
    const preview = await newsletterBackfillPreview.create();
    await recordAuditEventSafely({ action: "newsletter.backfill_preview_created", resourceType: "newsletter-preview", resourceId: preview.id, summary: { eligible: preview.counts.ELIGIBLE } });
    return jsonOk(preview, { status: 201 });
  }, errors);
}
