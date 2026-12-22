import "server-only";
import { jsonError } from "@/lib/api-utils";
import { logger } from "@/lib/logger";

/** 驗證管理 mutation 的明確 Origin；不信任 client 提供的 forwarded host。 */
export function requireSameOrigin(request: Request): Response | null {
  const origin = request.headers.get("origin");
  try {
    const expected = new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
    if (origin && origin !== "null" && origin === expected && request.headers.get("sec-fetch-site") !== "cross-site") return null;
  } catch {
    // 無效的站台 URL 無法建立可信任來源，保持拒絕。
    logger.error("security.site_url_invalid", { variable: "NEXT_PUBLIC_SITE_URL" });
  }
  return jsonError("請從本站管理頁面操作", 403);
}
