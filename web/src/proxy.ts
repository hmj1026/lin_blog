import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import type { NextRequest } from "next/server";
import { authEnv } from "@/env.auth";
import { getRateLimitSource } from "@/lib/client-ip";
import { normalizeRoutePattern } from "@/lib/rate-limit-key";
import { redirectRenamedSlug } from "@/lib/server/slug-redirect";
import { redirectUnpublishedCollaboration } from "@/lib/server/collaboration-redirect";
import { redirectPortfolio } from "@/lib/server/portfolio-redirect";
import { DRAFT_PAGES } from "@/modules/page-drafts/client";

const protectedPaths = ["/admin"];
const pageDraftPaths = new Set(DRAFT_PAGES.map((page) => `/api/page-drafts/${page}`));
const apiRateLimitWindowMs = 5 * 60 * 1000;
const apiRateLimitMax = 100;
const autosaveRateLimitMax = 300;
const fileRateLimitMax = 1000;
/** 只有上傳端點需要放寬到 next.config.mjs 的 32MB，其餘請求維持 10MB。 */
const defaultMaxBodyBytes = 10 * 1024 * 1024;
const cleanupIntervalMs = 60 * 1000; // 清理間隔

// 注意：僅限單一實例（single-instance only）。
// rateLimitStore 是 process 記憶體內的 Map，計數僅在單一 process 內有效；
// 若水平擴展為多個容器/實例，各實例會各自計數而無法共享限流狀態，
// 屆時須遷移至 Redis/Upstash 或改用 nginx `limit_req`（詳見 design.md D3）。
const globalWithRateLimit = globalThis as {
  __rateLimitStore?: Map<string, number[]>;
  __lastCleanup?: number;
};
const rateLimitStore: Map<string, number[]> =
  globalWithRateLimit.__rateLimitStore ?? new Map();
globalWithRateLimit.__rateLimitStore = rateLimitStore;

/**
 * 清理過期的 rate limit 記錄，防止記憶體洩漏
 */
function cleanupRateLimitStore() {
  const now = Date.now();
  const lastCleanup = globalWithRateLimit.__lastCleanup ?? 0;

  // 每 60 秒最多執行一次清理
  if (now - lastCleanup < cleanupIntervalMs) return;

  globalWithRateLimit.__lastCleanup = now;
  const windowStart = now - apiRateLimitWindowMs;

  for (const [key, timestamps] of rateLimitStore.entries()) {
    const valid = timestamps.filter((t) => t > windowStart);
    if (valid.length === 0) {
      rateLimitStore.delete(key);
    } else {
      rateLimitStore.set(key, valid);
    }
  }
}

function rateLimit(key: string, max: number) {
  const now = Date.now();
  const windowStart = now - apiRateLimitWindowMs;

  // 定期清理過期記錄
  cleanupRateLimitStore();

  const timestamps = (rateLimitStore.get(key) || []).filter((t) => t > windowStart);
  if (timestamps.length >= max) return false;
  timestamps.push(now);
  rateLimitStore.set(key, timestamps);
  return true;
}

/**
 * E2E 的所有測試共用一個伺服器與 IP，額度會被前面的測試用完，讓後面不相干的測試逾時。
 * 旗標只設定在 playwright.dev.config.ts，正式建置一律忽略；限流本身由單元測試驗證。
 */
const rateLimitDisabled = () => process.env.NODE_ENV !== "production" && process.env.E2E_DISABLE_API_RATE_LIMIT === "1";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname !== "/api/uploads" && Number(req.headers.get("content-length")) > defaultMaxBodyBytes) {
    return NextResponse.json({ success: false, message: "內容過大" }, { status: 413 });
  }

  // `/home/*` 只是 `/` 的 rewrite 目的（ADR-0008），直接請求改寫到不存在的路徑回 404。
  // rewrite 在 proxy 之後套用，所以經 `/` 進來的請求不受影響。
  if (pathname.startsWith("/home/")) {
    return NextResponse.rewrite(new URL("/_internal-route", req.url));
  }

  // Rate limiting for API routes
  if (pathname.startsWith("/api/")) {
    // 草稿自動儲存在每次停止輸入時送出，使用獨立且較高的額度
    const autosave = req.method === "PUT" && (pageDraftPaths.has(pathname) || /^\/api\/(?:posts|tools)\/[\w-]+\/draft$/.test(pathname));
    // 一個頁面就會讀多張圖：讀檔使用獨立額度，所有檔案合併計算。識別碼可用編碼寫成許多不同的網址，
    // 因此不看識別碼的格式，否則每種寫法各有一份額度。`..%2F` 不會轉到其他 API，不會藉此取得較高的額度
    const fileRead = (req.method === "GET" || req.method === "HEAD") && pathname.startsWith("/api/files/");
    const bucket = fileRead ? "files" : `${autosave ? "autosave:" : ""}${normalizeRoutePattern(pathname)}`;
    const max = fileRead ? fileRateLimitMax : autosave ? autosaveRateLimitMax : apiRateLimitMax;
    if (!rateLimitDisabled() && !rateLimit(`${getRateLimitSource(req.headers)}:${bucket}`, max)) {
      return NextResponse.json(
        { success: false, message: "Too many requests" },
        { status: 429 }
      );
    }
    return NextResponse.next();
  }

  // 舊作品集網址轉到案例頁；變更過代稱的公開網址轉到目前網址；未發布的合作邀約轉到合作聯絡
  const redirect = await redirectPortfolio(req) ?? await redirectUnpublishedCollaboration(req) ?? await redirectRenamedSlug(req);
  if (redirect) return redirect;

  // Protect admin routes
  const isProtected = protectedPaths.some((path) => pathname.startsWith(path));
  if (!isProtected) return NextResponse.next();

  const token = await getToken({ req, secret: authEnv.NEXTAUTH_SECRET });

  if (!token) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/:path*",
    "/home/:path*",
    "/blog/:slug",
    "/tools/:slug",
    "/cases/:slug",
    "/category/:category",
    "/life/:category",
    "/tag/:tag",
    "/collaboration",
    "/portfolio",
    { source: "/blog", has: [{ type: "query", key: "category" }] },
  ],
};
