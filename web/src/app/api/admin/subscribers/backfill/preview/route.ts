import { z, ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { newsletterQueries } from "@/lib/server-queries";
import { privateNoStore } from "@/lib/server/private-no-store";
import { newsletterBackfillPreview, NewsletterPreviewExpired } from "@/modules/newsletter";

export const dynamic = "force-dynamic";
const emptyRequest = z.object({}).strict();
const previewId = z.string().min(1).max(100);

/** 只回覆固定錯誤，不洩漏候選資料。 */
function failure(error: unknown) {
  if (error instanceof ZodError || error instanceof SyntaxError) return privateNoStore(jsonError("預覽範圍由伺服器產生，不能指定名單或截止時間", 400));
  if (error instanceof NewsletterPreviewExpired) return privateNoStore(jsonError("預覽已失效，請重新產生", 409));
  logger.error("newsletter.preview_error", { code: "PREVIEW_UNAVAILABLE" });
  return privateNoStore(jsonError("預覽暫時無法完成，請重新嘗試", 500));
}

/** 讀取既有快照並呈現目前 readiness；候選範圍不會擴張。 */
export async function GET(request: Request) {
  const denied = await requirePermission("subscribers:view");
  if (denied) return privateNoStore(denied);
  try { return privateNoStore(jsonOk(await newsletterQueries.getBackfillPreview(previewId.parse(new URL(request.url).searchParams.get("id"))))); }
  catch (error) { return failure(error); }
}

/** 只保存預覽，不簽發憑證、不建立可執行批次。 */
export async function POST(request: Request) {
  const denied = await requirePermission("subscribers:send");
  if (denied) return privateNoStore(denied);
  const originError = requireSameOrigin(request);
  if (originError) return privateNoStore(originError);
  try {
    emptyRequest.parse(await request.json());
    const preview = await newsletterBackfillPreview.create();
    await recordAuditEventSafely({ action: "newsletter.backfill_preview_created", resourceType: "newsletter-preview", resourceId: preview.id, summary: { eligible: preview.counts.ELIGIBLE } });
    return privateNoStore(jsonOk(preview, { status: 201 }));
  } catch (error) { return failure(error); }
}
