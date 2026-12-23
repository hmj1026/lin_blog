import "server-only";
import { badRequest } from "@/lib/errors";

/**
 * 讀取內容必須是 JSON 物件的請求；不是時丟出 400，由 `handleApiError` 轉成回應。
 *
 * 不在 `handleApiError` 統一處理 `SyntaxError`，因為伺服器自己的資料解析失敗也會是
 * 這個型別，不應回報成使用者輸入錯誤。
 */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw badRequest("請求內容不是有效的 JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("請求內容必須是 JSON 物件");
  }
  return body as Record<string, unknown>;
}
