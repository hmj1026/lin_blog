import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { guardedRoute } from "@/lib/server/guarded-route";
import { readLimitedJson } from "@/lib/server/read-limited-json";
import { newsletterErasure } from "@/modules/newsletter";
import type { EraseSubscriptionResult } from "@/modules/newsletter/application/subscription-erasure";
import { MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH } from "@/modules/newsletter/client";

// 公開快取不受影響：訂閱資料不顯示在公開頁

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024;
const SUBSCRIPTION_ID = /^[A-Za-z0-9_-]{1,64}$/;

const bodySchema = z.object({
  email: z.string().min(1).max(MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH),
  confirmedRequest: z.boolean().default(false),
});

type Refusal = Exclude<EraseSubscriptionResult, "erased">;

const REFUSALS: Record<Refusal, { message: string; status: number; code?: string }> = {
  "not-found": { message: "找不到這筆訂閱資料", status: 404 },
  "email-mismatch": { message: "輸入的 Email 與這筆訂閱資料不符", status: 400 },
  // 名單載入後讀者才取消訂閱時，畫面靠代碼補出確認勾選
  "confirmation-required": { message: "請先確認當事人已提出刪除要求", status: 400, code: "CONFIRMATION_REQUIRED" },
  sending: { message: "這位訂閱者有信件正在寄送，請稍後再試", status: 409 },
  busy: { message: "目前有其他作業正在處理訂閱資料，請稍後再試", status: 409 },
};

function refuse(reason: Refusal) {
  const { message, status, code } = REFUSALS[reason];
  return jsonError(message, status, undefined, code);
}

/** DELETE — 依當事人要求永久刪除訂閱者個資。回應、稽核與日誌都不含 Email。 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return guardedRoute(request, ["subscribers:configure"], "admin.subscribers.erase_failed", async () => {
    const { id } = await params;
    if (!SUBSCRIPTION_ID.test(id)) return refuse("not-found");
    const body = bodySchema.safeParse(await readLimitedJson(request, MAX_BODY_BYTES));
    if (!body.success) return jsonError("請輸入這筆訂閱資料的 Email", 400);
    const actorId = (await getSession())?.user?.id;
    if (!actorId) return jsonError("未授權", 401);
    const result = await newsletterErasure.erase({ id, actorId, ...body.data });
    return result === "erased" ? jsonOk({ erased: true }) : refuse(result);
  });
}
