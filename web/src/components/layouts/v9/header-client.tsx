"use client";

import Link from "next/link";
import { AdminEntryMenu, AdminEntryPanel } from "@/components/admin-entry-menu";
import { IdentityImage } from "@/components/identity-image";
import { useAdminEntry } from "@/hooks/use-admin-entry";
import { useMobileMenu } from "@/hooks/use-mobile-menu";

type NavItem = { href: string; label: string };

/** 導覽連結；目前頁面以底線標示並以 aria-current 告知。桌機把合作聯絡做成按鈕。 */
function NavLinks({ items, pathname, pill = false }: { items: NavItem[]; pathname: string; pill?: boolean }) {
  return items.map(({ href, label }) => (
    <Link key={href} href={href as never} className={pill && href === "/contact" ? "v9-pill" : undefined}
      aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}>
      {label}
    </Link>
  ));
}

/** V9 頁首的互動部分：860px 以下導覽收進選單按鈕。深色切換在頁尾。 */
export function V9HeaderClient({ siteName, brandLogo, navItems, showSearch }: {
  siteName: string; brandLogo?: string | null; navItems: NavItem[]; showSearch: boolean;
}) {
  const { pathname, open, ready, menuId, buttonRef, toggle, onKeyDown } = useMobileMenu();
  const adminUser = useAdminEntry();

  return (
    <header className="v9-header" onKeyDown={onKeyDown}>
      <div className="v9-bar">
        <Link href="/" aria-label={`${siteName}，返回首頁`} className="v9-logo">
          {brandLogo && <IdentityImage src={brandLogo} alt="" />}
          {siteName}
        </Link>
        <nav aria-label="主要導覽" className="v9-nav"><NavLinks items={navItems} pathname={pathname} pill /></nav>
        {showSearch && (
          <Link href="/search" aria-label="搜尋" className="v9-icon">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m16 16 5 5" />
            </svg>
          </Link>
        )}
        {adminUser && <div className="v9-admin"><AdminEntryMenu adminUser={adminUser} /></div>}
        <button ref={buttonRef} type="button" aria-label="選單" aria-expanded={open} aria-controls={menuId}
          onClick={toggle} disabled={!ready} className="v9-icon v9-toggle">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d={open ? "M5 5l14 14M19 5L5 19" : "M3 6h18M3 12h18M3 18h18"} />
          </svg>
        </button>
      </div>
      <div id={menuId}>
        {open && (
          <nav aria-label="手機選單" className="v9-menu">
            <NavLinks items={navItems} pathname={pathname} />
            {adminUser && <AdminEntryPanel adminUser={adminUser} />}
          </nav>
        )}
      </div>
    </header>
  );
}
