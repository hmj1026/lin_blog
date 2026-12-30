"use client";

import Link from "next/link";
import { AdminEntryMenu, AdminEntryPanel } from "@/components/admin-entry-menu";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAdminEntry } from "@/hooks/use-admin-entry";
import { useMobileMenu } from "@/hooks/use-mobile-menu";

type NavItem = { href: string; label: string };

/** 導覽連結；目前頁面以底線與顏色標示，並以 aria-current 告知。 */
function NavLinks({ items, pathname, className }: { items: NavItem[]; pathname: string; className: string }) {
  return items.map(({ href, label }) => (
    <Link
      key={href}
      href={href as never}
      aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}
      className={`text-primary underline-offset-8 hover:text-purple hover:underline aria-[current=page]:text-purple aria-[current=page]:underline aria-[current=page]:decoration-2 ${className}`}
    >
      {label}
    </Link>
  ));
}

/** 筆記風頁首的互動部分：單層導覽、手機選單、搜尋、深色模式與管理員入口。 */
export function NotebookHeaderClient({ siteName, brandLogo, navItems, showSearch }: {
  siteName: string;
  brandLogo?: string | null;
  navItems: NavItem[];
  showSearch: boolean;
}) {
  const { pathname, open, ready, menuId, buttonRef, toggle, onKeyDown } = useMobileMenu();
  const adminUser = useAdminEntry();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur-sm" onKeyDown={onKeyDown}>
      <div className="mx-auto flex h-[60px] w-full max-w-[1128px] items-center justify-between gap-2 px-3 md:px-6 lg:h-[68px]">
        <Link href="/" aria-label={`${siteName}，返回首頁`} className="notebook-serif min-w-0 overflow-hidden whitespace-nowrap">
          <Logo brandLogo={brandLogo} siteName={siteName} />
        </Link>
        <nav aria-label="主要導覽" className="hidden items-center gap-8 lg:flex">
          <NavLinks items={navItems} pathname={pathname} className="whitespace-nowrap text-sm" />
        </nav>
        <div className="flex shrink-0 items-center gap-1">
          {showSearch && (
            <Link href="/search" aria-label="搜尋" className="flex size-11 items-center justify-center text-primary">
              <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </Link>
          )}
          <div className="hidden items-center gap-2 lg:flex">
            <ThemeToggle />
            {adminUser && <AdminEntryMenu adminUser={adminUser} />}
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-label="選單"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={toggle}
            disabled={!ready}
            className="flex size-11 items-center justify-center text-primary lg:hidden"
          >
            <svg className="size-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeWidth={2} d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
            </svg>
          </button>
        </div>
      </div>
      <div id={menuId} className="lg:hidden">
        {open && (
          <nav aria-label="手機選單" className="flex max-h-[calc(100dvh-60px)] flex-col overflow-y-auto border-t border-line px-5 py-3">
            <NavLinks items={navItems} pathname={pathname} className="flex min-h-11 items-center" />
            <div className="flex min-h-11 items-center justify-between text-primary">
              顯示模式<ThemeToggle />
            </div>
            {adminUser && <AdminEntryPanel adminUser={adminUser} />}
          </nav>
        )}
      </div>
    </header>
  );
}
