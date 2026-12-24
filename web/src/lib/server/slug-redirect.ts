// proxy 使用，不可匯入 "server-only"
import { NextResponse, type NextRequest } from "next/server";
import { readCachedRedirects } from "@/lib/slug-redirect-cache";
import { buildSlugRedirects, loadSlugRedirectSources, resolveSlugRedirect, toRedirectLookup } from "@/modules/posts";

/**
 * 舊代稱的 301 轉址；不需轉址時回傳 null。
 * 標示 no-store：代稱可能改回來，瀏覽器記住舊轉址會形成循環。
 */
export async function redirectRenamedSlug(request: NextRequest): Promise<NextResponse | null> {
  const { pathname, searchParams } = request.nextUrl;
  const lookup = toRedirectLookup(pathname, searchParams);
  if (!lookup) return null;
  const table = await readCachedRedirects(async () => buildSlugRedirects(await loadSlugRedirectSources()));
  const destination = table && resolveSlugRedirect(table, lookup, searchParams);
  if (!destination) return null;
  return NextResponse.redirect(new URL(destination, request.url), { status: 301, headers: { "Cache-Control": "no-store" } });
}
