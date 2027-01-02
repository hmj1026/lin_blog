"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAdminEntry } from "@/hooks/use-admin-entry";
import { useHydrated } from "@/hooks/use-hydrated";
import { AdminEntryMenu, AdminEntryPanel } from "@/components/admin-entry-menu";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

export type NavItem = { href: string; label: string };

function NavLink({ href, label }: NavItem) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(href + "/");
  return (
    <Link
      href={href as never}
      className={`text-sm font-medium transition-colors ${
        active 
          ? "text-accent-600 dark:text-accent font-semibold"
          : "text-base-300 hover:text-accent-600 dark:text-base-500 dark:hover:text-accent"
      }`}
    >
      {label}
    </Link>
  );
}

function SearchInput() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // URL 派生的初始／重設值：路由變更時以 render 期 reset（React 官方
  // adjusting-state-when-props-change 模式）取代 effect 內 setState。
  // reset key 用 pathname + urlQuery：維持原行為——任何 pathname 變更
  // （含非 /search 間導航）都會把輸入框重設為 URL 派生值（非 /search 為空字串）
  const urlQuery = pathname === "/search" ? (searchParams.get("q") ?? "") : "";
  const [query, setQuery] = useState(urlQuery);
  const [prevResetKey, setPrevResetKey] = useState({ pathname, urlQuery });
  if (pathname !== prevResetKey.pathname || urlQuery !== prevResetKey.urlQuery) {
    setPrevResetKey({ pathname, urlQuery });
    setQuery(urlQuery);
  }
  // hydration gate：掛載完成前禁用輸入與送出，避免 controlled input 在
  // onChange 附掛前被寫值，導致送出時 React state 仍為 SSR 初始空字串
  // （同 site-search-form.tsx 的既有模式）
  const hydrated = useHydrated();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      router.push(`/search?q=${encodeURIComponent(query.trim())}` as never);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="relative">
      <input
        type="text"
        disabled={!hydrated}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="搜尋..."
        className="w-32 rounded-full border border-control bg-white/80 px-4 py-2 text-sm text-primary placeholder:text-base-300 focus:w-48 focus:border-primary focus:outline-hidden transition-all dark:bg-base-100 dark:placeholder:text-base-500"
      />
      <button
        type="submit"
        disabled={!hydrated}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-base-300 hover:text-primary dark:text-base-600"
        aria-label="搜尋"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
      </button>
    </form>
  );
}

export function NavbarClient({
  navItems,
  siteInfo,
  showSearch = true,
}: {
  navItems: NavItem[];
  showSearch?: boolean;
  siteInfo?: { brandLogo?: string | null; siteName?: string; tagline?: string };
}) {
  const [open, setOpen] = useState(false);
  // hydration 前點擊沒有作用，按鈕在此之前維持停用
  const hydrated = useHydrated();
  const adminUser = useAdminEntry();
  const navGap = adminUser ? "gap-6" : "gap-8";
  const actionGap = adminUser ? "gap-2" : "gap-3";
  const homeLabel = [siteInfo?.siteName?.trim(), siteInfo?.tagline?.trim()].filter(Boolean).join(" ");

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 shadow-card backdrop-blur-sm dark:bg-base-50">
      <div className="section-shell flex items-center justify-between py-4">
        <Link href="/" aria-label={homeLabel ? `${homeLabel}，返回首頁` : "返回首頁"}>
          <Logo brandLogo={siteInfo?.brandLogo} siteName={siteInfo?.siteName} tagline={siteInfo?.tagline} />
        </Link>
        <nav aria-label="主要導覽" className={`hidden items-center ${navGap} lg:flex`}>
          {navItems.map((item) => (
            <NavLink key={item.href} {...item} />
          ))}
        </nav>
        <div className={`hidden items-center ${actionGap} lg:flex`}>
          {/* 搜尋欄位 */}
          {showSearch && (
            <Suspense fallback={null}>
              <SearchInput />
            </Suspense>
          )}
          {/* 主題切換 */}
          <ThemeToggle />
          {adminUser && <AdminEntryMenu adminUser={adminUser} />}
        </div>
        <button
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line text-primary lg:hidden"
          onClick={() => setOpen((v) => !v)}
          disabled={!hydrated}
          aria-label="切換選單"
        >
          <span className="sr-only">開啟選單</span>
          <div className="flex w-6 flex-col gap-1.5">
            <span className={`h-0.5 w-full bg-primary transition ${open ? "translate-y-2 rotate-45" : ""}`} />
            <span className={`h-0.5 w-full bg-primary transition ${open ? "opacity-0" : ""}`} />
            <span className={`h-0.5 w-full bg-primary transition ${open ? "-translate-y-2 -rotate-45" : ""}`} />
          </div>
        </button>
      </div>
      {open && (
        <div className="border-t border-line bg-white/95 backdrop-blur-md px-6 py-4 shadow-2xl lg:hidden dark:bg-neutral-900/95 dark:border-neutral-800">
          <div className="flex flex-col gap-4">
            {navItems.map((item) => (
              <NavLink key={item.href} {...item} />
            ))}
            {adminUser && <AdminEntryPanel adminUser={adminUser} />}
          </div>
        </div>
      )}
    </header>
  );
}
