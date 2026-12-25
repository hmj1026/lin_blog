"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useRef, useState } from "react";
import { AdminEntryMenu, AdminEntryPanel } from "@/components/admin-entry-menu";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAdminEntry } from "@/hooks/use-admin-entry";

type NavItem = { href: string; label: string };

/** 導覽連結；桌機與手機選單共用。 */
function NavLinks({ items, className }: { items: NavItem[]; className: string }) {
  const pathname = usePathname();
  return items.map(({ href, label }) => (
    <Link
      key={href}
      href={href as never}
      aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}
      className={`text-primary underline-offset-8 hover:underline aria-[current=page]:underline ${className}`}
    >
      {label}
    </Link>
  ));
}

/** 編輯風頁首的互動部分：單層導覽、手機選單、搜尋、深色模式與管理員入口。 */
export function EditorialHeaderClient({ siteName, brandLogo, navItems }: {
  siteName: string;
  brandLogo?: string | null;
  navItems: NavItem[];
}) {
  const pathname = usePathname();
  // 記下開啟選單時的路徑：換頁後路徑不同，選單自然收起
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = openedAt === pathname;
  const menuId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const adminUser = useAdminEntry();

  return (
    <header
      className="sticky top-0 z-40 border-b border-line bg-base-75"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpenedAt(null);
        menuButton.current?.focus();
      }}
    >
      <div className="section-shell flex h-[60px] items-center justify-between gap-4 lg:h-20">
        <Link href="/" aria-label={`${siteName}，返回首頁`} className="min-w-0 overflow-hidden whitespace-nowrap">
          <Logo brandLogo={brandLogo} siteName={siteName} />
        </Link>
        <nav aria-label="主要導覽" className="hidden items-center gap-8 lg:flex xl:gap-10">
          <NavLinks items={navItems} className="whitespace-nowrap text-sm" />
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/search" aria-label="搜尋" className="flex size-11 items-center justify-center text-primary">
            <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </Link>
          <div className="hidden items-center gap-2 lg:flex">
            <ThemeToggle />
            {adminUser && <AdminEntryMenu adminUser={adminUser} />}
          </div>
          <button
            ref={menuButton}
            type="button"
            aria-label="選單"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpenedAt(open ? null : pathname)}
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
          <nav aria-label="手機選單" className="section-shell flex max-h-[calc(100dvh-60px)] flex-col overflow-y-auto border-t border-line py-3">
            <NavLinks items={navItems} className="flex min-h-11 items-center" />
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
