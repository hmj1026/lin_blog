import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { getRateLimitSource } from "@/lib/client-ip";
import { ApiException } from "@/lib/errors";
import { readLimitedJson } from "@/lib/server/read-limited-json";
import { logger } from "@/lib/logger";
import { privateNoStore } from "@/lib/server/private-no-store";
import { inquiryNotification, inquirySubmission } from "@/modules/inquiries";

// 公開快取不受影響：聯絡資料不顯示在公開頁
export const dynamic = "force-dynamic";

/** 只擋掉明顯過大的內容；各欄位上限由 domain 規則回報。 */
const field = z.string().max(20_000);
const requestSchema = z.object({
  submissionId: z.string().max(64),
  name: field,
  email: field,
  typeId: z.string().max(64),
  message: field,
  // 選填；更新前就開著的頁面不會送出
  details: z.record(z.string().max(64), field).optional(),
  consent: z.boolean(),
  captchaToken: z.string().max(4096),
});

const INVALID_MESSAGE = "輸入內容有誤，請確認後再試";
const MAX_BODY_BYTES = 64 * 1024;

/** 寄送通知不影響回應；只記錄識別碼與結果。`code` 是有誤的欄位，供表單標示。 */
async function submit(request: Request, requestId: string) {
  const parsed = requestSchema.safeParse(await readLimitedJson(request, MAX_BODY_BYTES));
  if (!parsed.success) return jsonError(INVALID_MESSAGE, 400);

  const result = await inquirySubmission.submit({
    ...parsed.data,
    // 原始 IP 只傳入限流器，不得寫入日誌或資料庫
    sourceKey: getRateLimitSource(request.headers),
    hostname: request.headers.get("host")?.trim() || undefined,
  });
  logger.info("contact.submit.result", {
    requestId,
    result: result.status,
    ...(result.status === "created" ? { inquiryId: result.id } : {}),
    ...(result.status === "captcha-failed" ? { reason: result.reason } : {}),
  });

  switch (result.status) {
    case "created": {
      after(() => inquiryNotification.notify(result.id));
      return jsonOk({ message: result.message }, { status: 201 });
    }
    case "duplicate":
      return jsonOk({ message: result.message });
    case "unavailable":
      return jsonError("合作聯絡表單目前未開放，請改用其他聯絡方式", 503);
    case "rate-limited":
      return jsonError("送出過於頻繁，請稍後再試", 429, { "Retry-After": String(result.retryAfterSeconds) });
    case "invalid":
      return jsonError(Object.values(result.errors).join("；"), 400, undefined, Object.keys(result.errors)[0]);
    case "type-unavailable":
      return jsonError("所選邀約類型已停用，請重新選擇", 409, undefined, "typeId");
    case "fields-changed":
      return jsonError("邀約類型的表單欄位已更新，請重新整理頁面並確認填寫內容", 409, undefined, "typeId");
    case "service-unavailable":
      return jsonError("所選服務目前未提供，請重新選擇", 409, undefined, "service");
    case "captcha-failed":
      return jsonError("人機驗證未通過，請重新驗證，或改用其他聯絡方式", 403);
  }
}

/** POST /api/contact — 送出合作聯絡。 */
export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    return privateNoStore(await submit(request, requestId));
  } catch (error) {
    if (error instanceof ApiException) return privateNoStore(jsonError(error.message, error.status));
    // 例外訊息可能帶有欄位內容，只記錄錯誤類別
    logger.error("contact.submit.error", { requestId, code: error instanceof Error ? error.name : "UNKNOWN" });
    return privateNoStore(jsonError("系統無法保存，請稍後再試", 500));
  }
}
