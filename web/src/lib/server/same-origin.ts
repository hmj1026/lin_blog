import "server-only";
import { jsonError } from "@/lib/api-utils";
import { logger } from "@/lib/logger";

const GENERIC_MESSAGE = "請從本站管理頁面操作";
const LOGGED_ORIGIN_LENGTH = 200;

/** 來源由用戶端提供：移除控制字元與換行並截短，避免偽造日誌內容。 */
const forLog = (value: string | null) =>
  value?.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, "").slice(0, LOGGED_ORIGIN_LENGTH) ?? null;

/**
 * 驗證管理 mutation 的明確 Origin；不信任 client 提供的 forwarded host。
 * 只供後台端點使用：拒絕訊息會指出後台網址。
 */
export function requireSameOrigin(request: Request): Response | null {
  const origin = request.headers.get("origin");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    const expected = new URL(siteUrl || request.url).origin;
    if (origin && origin !== "null" && origin === expected && request.headers.get("sec-fetch-site") !== "cross-site") return null;
    logger.warn("security.origin_rejected", { origin: forLog(origin), expected });
    // 未設定站台網址時，request.url 可能是反向代理後的內部位址，不拿來指路
    return jsonError(siteUrl ? `請改由 ${expected}/admin 登入後再操作` : GENERIC_MESSAGE, 403);
  } catch {
    // 無效的站台 URL 無法建立可信任來源，保持拒絕。
    logger.error("security.site_url_invalid", { variable: "NEXT_PUBLIC_SITE_URL" });
    return jsonError(GENERIC_MESSAGE, 403);
  }
}
