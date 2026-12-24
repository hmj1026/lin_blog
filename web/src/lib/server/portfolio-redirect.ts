// proxy 使用，不可匯入 "server-only"
import { NextResponse, type NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { readShowCases } from "@/lib/prisma/case-visibility";

/**
 * 舊作品集網址轉到 `/cases`；案例頁關閉時回傳 null，由 Next.js 回應 404。
 * 301 標示 no-store，之後關閉案例頁瀏覽器才不會沿用舊轉址。
 */
export async function redirectPortfolio(request: NextRequest): Promise<NextResponse | null> {
  if (request.nextUrl.pathname !== "/portfolio") return null;
  try {
    if (!(await readShowCases())) return null;
  } catch (error) {
    logger.error("portfolio_redirect.load_failed", { code: error instanceof Error ? error.name : "UNKNOWN" });
    return null;
  }
  const destination = new URL(`/cases${request.nextUrl.search}`, request.url);
  return NextResponse.redirect(destination, { status: 301, headers: { "Cache-Control": "no-store" } });
}
