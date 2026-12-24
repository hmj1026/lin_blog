import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute } from "@/lib/server/guarded-route";
import { readLimitedJson } from "@/lib/server/read-limited-json";
import { newsletterErasure } from "@/modules/newsletter";
import { MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH } from "@/modules/newsletter/client";

// 公開快取不受影響：訂閱資料不顯示在公開頁

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024;
const SUBSCRIPTION_ID = /^[A-Za-z0-9_-]{1,64}$/;

const bodySchema = z.object({
  email: z.string().min(1).max(MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH),
  confirmedRequest: z.boolean().default(false),
});

const REFUSALS = {
  "not-found": ["找不到這筆訂閱資料", 404],
  "email-mismatch": ["輸入的 Email 與這筆訂閱資料不符", 400],
  "confirmation-required": ["請先確認當事人已提出刪除要求", 400],
  sending: ["這位訂閱者有信件正在寄送，請稍後再試", 409],
} as const;

function refuse(reason: keyof typeof REFUSALS) {
  const [message, status] = REFUSALS[reason];
  return jsonError(message, status);
}

/** DELETE —依當事人要求永久刪除訂閱者個資。回應、稽核與日誌都不含 Email。 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return guardedRoute(request, ["subscribers:configure"], "admin.subscribers.erase_failed", async () => {
    const { id } = await params;
    if (!SUBSCRIPTION_ID.test(id)) return refuse("not-found");
    const body = bodySchema.safeParse(await readLimitedJson(request, MAX_BODY_BYTES));
    if (!body.success) return jsonError("請輸入這筆訂閱資料的 Email", 400);
    const result = await newsletterErasure.erase({ id, ...body.data });
    if (result !== "erased") return refuse(result);
    await recordAuditEventSafely({
      action: "newsletter.subscription_erased", resourceType: "newsletter-subscription", resourceId: id,
      summary: { affectedCount: 1 },
    });
    return jsonOk({ erased: true });
  });
}
