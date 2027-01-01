// proxy 使用，不可匯入 "server-only"
import { NextResponse, type NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { readCachedRedirects, readCachedToolRedirects } from "@/lib/slug-redirect-cache";
import { toolQueriesPrisma } from "@/modules/tools/infrastructure/prisma/tool-queries.prisma";
import { buildToolSlugRedirects } from "@/modules/tools/domain/slug-redirects";
import { buildSlugRedirects, loadSlugRedirectSources, resolveSlugRedirect, toRedirectLookup } from "@/modules/posts";

/**
 * 舊代稱的 301 轉址；不需轉址時回傳 null。
 * 標示 no-store：代稱可能改回來，瀏覽器記住舊轉址會形成循環。
 */
export async function redirectRenamedSlug(request: NextRequest): Promise<NextResponse | null> {
  const { pathname, searchParams } = request.nextUrl;
  if (pathname.startsWith("/tools/")) {
    const match = /^\/tools\/([^/]+)$/.exec(pathname);
    if (!match) return null;
    let slug: string;
    try {
      slug = decodeURIComponent(match[1]);
    } catch (error) {
      logger.warn("slug_redirect.decode_failed", { code: error instanceof Error ? error.name : "UNKNOWN" });
      return null;
    }
    const table = await readCachedToolRedirects(async () => buildToolSlugRedirects(await toolQueriesPrisma.listFormerSlugs()));
    const destination = table?.get(slug);
    if (!destination) return null;
    const url = new URL(destination, request.url);
    url.search = request.nextUrl.search;
    return NextResponse.redirect(url, { status: 301, headers: { "Cache-Control": "no-store" } });
  }
  let lookup: ReturnType<typeof toRedirectLookup>;
  try {
    lookup = toRedirectLookup(pathname, searchParams);
  } catch (error) {
    // 編碼不正確的網址交給頁面回應
    logger.warn("slug_redirect.decode_failed", { code: error instanceof Error ? error.name : "UNKNOWN" });
    return null;
  }
  if (!lookup) return null;
  const table = await readCachedRedirects(async () => buildSlugRedirects(await loadSlugRedirectSources()));
  const destination = table && resolveSlugRedirect(table, lookup, searchParams);
  if (!destination) return null;
  return NextResponse.redirect(new URL(destination, request.url), { status: 301, headers: { "Cache-Control": "no-store" } });
}
