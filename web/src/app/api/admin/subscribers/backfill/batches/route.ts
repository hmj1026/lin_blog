import { z, ZodError } from "zod";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { logger } from "@/lib/logger";
import { newsletterQueries } from "@/lib/server-queries";
import { privateNoStore } from "@/lib/server/private-no-store";
import { newsletterBackfillBatch, NewsletterBatchConflict, NewsletterConfigurationUnavailable } from "@/modules/newsletter";

export const dynamic = "force-dynamic";
const idSchema = z.string().min(1).max(100);
const mutation = z.union([
  z.object({ action: z.literal("start"), previewId: idSchema }).strict(),
  z.object({ action: z.enum(["pause", "resume", "cancel"]), id: idSchema }).strict(),
]);

/** 固定錯誤文案，不回傳設定或資料庫例外。 */
function failure(error: unknown) {
  if (error instanceof ZodError || error instanceof SyntaxError) return privateNoStore(jsonError("批次操作格式不正確", 400));
  if (error instanceof NewsletterConfigurationUnavailable) return privateNoStore(jsonError("請開啟寄信並完成目前配置的 24 小時內管理者測試", 409));
  if (error instanceof NewsletterBatchConflict) return privateNoStore(jsonError("預覽或批次狀態已改變，請重新整理", 409));
  logger.error("newsletter.batch_error", { code: "BATCH_UNAVAILABLE" });
  return privateNoStore(jsonError("批次操作暫時無法完成", 500));
}

/** 僅讀取 aggregate 進度，權限與訂閱名單一致。 */
export async function GET(request: Request) {
  const denied = await requirePermission("subscribers:view");
  if (denied) return privateNoStore(denied);
  try {
    const id = new URL(request.url).searchParams.get("id");
    return privateNoStore(jsonOk(id ? await newsletterQueries.getBackfillBatch(idSchema.parse(id)) : await newsletterQueries.listBackfillBatches()));
  } catch (error) { return failure(error); }
}

/** 操作者只取自 session；開始、暫停、恢復與取消共用 send 權限。 */
export async function POST(request: Request) {
  const denied = await requirePermission("subscribers:send");
  if (denied) return privateNoStore(denied);
  const originError = requireSameOrigin(request);
  if (originError) return privateNoStore(originError);
  try {
    const input = mutation.parse(await request.json());
    const session = await getSession();
    if (!session?.user?.id) return privateNoStore(jsonError("請先登入", 401));
    const actorId = session.user.id;
    const result = input.action === "start" ? await newsletterBackfillBatch.start({ previewId: input.previewId, actorId }) : await newsletterBackfillBatch.control({ ...input, actorId });
    await recordAuditEventSafely({ action: `newsletter.batch_${input.action}`, resourceType: "newsletter-batch", resourceId: result.id, summary: { included: result.included, skipped: result.skipped } });
    return privateNoStore(jsonOk(result));
  } catch (error) { return failure(error); }
}
