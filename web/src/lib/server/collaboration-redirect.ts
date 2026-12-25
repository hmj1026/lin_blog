// proxy 使用，不可匯入 "server-only"
import { NextResponse, type NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { isCollaborationRedirected } from "@/modules/site-pages/collaboration-redirect";

/**
 * 未發布的合作邀約轉到 `/contact`；不需轉址時回傳 null。
 * 頁面層只能回 308，且 301 須標示 no-store，重新發布後瀏覽器才不會沿用舊轉址。
 */
export async function redirectUnpublishedCollaboration(request: NextRequest): Promise<NextResponse | null> {
  if (request.nextUrl.pathname !== "/collaboration") return null;
  try {
    if (!(await isCollaborationRedirected())) return null;
  } catch (error) {
    // 讀取失敗交給頁面回應，不猜測發布狀態
    logger.error("collaboration_redirect.load_failed", { code: error instanceof Error ? error.name : "UNKNOWN" });
    return null;
  }
  const destination = new URL(`/contact${request.nextUrl.search}`, request.url);
  return NextResponse.redirect(destination, { status: 301, headers: { "Cache-Control": "no-store" } });
}
