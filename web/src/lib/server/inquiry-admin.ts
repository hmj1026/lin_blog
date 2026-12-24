import "server-only";
import { ZodError } from "zod";
import { jsonError, requirePermission } from "@/lib/api-utils";
import { ApiException } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { privateNoStore } from "@/lib/server/private-no-store";
import { requireSameOrigin } from "@/lib/server/same-origin";

export const INQUIRY_PERMISSION = "inquiries:manage";
export const EXPORT_PERMISSION = "exports:download";

/**
 * 聯絡資料相關 API 的錯誤回應。不使用 `handleApiError`：非預期例外的訊息可能
 * 帶有稱呼、Email、內容或備註，只能記錄錯誤類別。
 */
function failure(error: unknown, event: string) {
  if (error instanceof ApiException) return jsonError(error.message, error.status);
  if (error instanceof ZodError) return jsonError(error.issues[0]?.message ?? "輸入驗證失敗", 400);
  logger.error(event, { code: error instanceof Error ? error.name : "UNKNOWN" });
  return jsonError("系統發生錯誤，請稍後再試", 500);
}

/** 依序檢查權限，寫入請求另驗同源，通過後執行；回應一律不可快取。 */
export async function guardedRoute(
  request: Request,
  permissions: string[],
  event: string,
  handle: () => Promise<Response>
): Promise<Response> {
  for (const permission of permissions) {
    const denied = await requirePermission(permission);
    if (denied) return privateNoStore(denied);
  }
  if (request.method !== "GET") {
    const foreign = requireSameOrigin(request);
    if (foreign) return privateNoStore(foreign);
  }
  try {
    return privateNoStore(await handle());
  } catch (error) {
    return privateNoStore(failure(error, event));
  }
}
