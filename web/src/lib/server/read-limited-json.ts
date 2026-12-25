import "server-only";
import { ApiException } from "@/lib/errors";

/**
 * 公開端點讀取 JSON：只接受 `application/json`，並以實際讀到的位元組數限制大小
 * （`Content-Length` 可以作假），超過時停止讀取。內容不是 JSON 時回傳 null。
 *
 * @throws {ApiException} 415 類型不符；413 內容過大
 */
export async function readLimitedJson(request: Request, maxBytes: number): Promise<unknown> {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new ApiException("請以 JSON 格式送出", 415);

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
    size += next.value.byteLength;
    if (size > maxBytes) {
      await reader!.cancel();
      throw new ApiException("送出的內容過大", 413);
    }
    chunks.push(next.value);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
