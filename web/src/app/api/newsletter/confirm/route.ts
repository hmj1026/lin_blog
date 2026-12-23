import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { logger } from "@/lib/logger";
import { newsletterUseCases } from "@/modules/newsletter";
import { MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH } from "@/modules/newsletter/client";

// 公開快取不受影響：訂閱資料不顯示在公開頁

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  token: z.string().trim().min(1).max(512),
  name: z.string().max(MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH).optional(),
});
const GENERIC_INVALID_MESSAGE = "確認連結無效或已逾期，請重新申請";

/** POST /api/newsletter/confirm — 只接受使用者明確送出的 token。 */
export async function POST(request: Request) {
  const requestId = randomUUID();
  let parsed: z.ZodSafeParseResult<z.infer<typeof requestSchema>>;
  try {
    parsed = requestSchema.safeParse(await request.json());
  } catch {
    return jsonError(GENERIC_INVALID_MESSAGE, 400);
  }
  if (!parsed.success) return jsonError(GENERIC_INVALID_MESSAGE, 400);

  try {
    const result = await newsletterUseCases.confirm(parsed.data);
    if (result.status === "confirmed") {
      logger.info("newsletter.confirmed", { requestId, result: "confirmed" });
      return jsonOk({ confirmed: true });
    }
    logger.warn("newsletter.confirmation_rejected", { requestId, result: result.status });
    return jsonError(GENERIC_INVALID_MESSAGE, 400);
  } catch {
    logger.error("newsletter.confirmation_error", { requestId, code: "UNEXPECTED_ERROR" });
    return jsonError("系統發生錯誤，請稍後再試", 500);
  }
}
