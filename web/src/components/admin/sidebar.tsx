"use client";

import { PlainButton } from "@/components/ui/button";
import { FileText, Images, Inbox, LayoutDashboard, Palette, Settings, Wrench, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import brandMark from "@/app/icon.svg";
import { findCurrentTab, type AdminNavigationIcon, type AdminNavigationSection } from "@/lib/admin-navigation";

const ICONS: Record<AdminNavigationIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  content: FileText,
  media: Images,
  appearance: Palette,
  contacts: Inbox,
  settings: Settings,
  tools: Wrench,
};

function SidebarNav({
  pathname,
  onNavigate,
  sections,
  account,
  siteName,
}: {
  pathname: string;
  onNavigate?: () => void;
  sections: AdminNavigationSection[];
  account: { email: string; roleName: string };
  siteName: string;
}) {
  const current = findCurrentTab(sections, pathname)?.section;
  return (
    <>
      <div className="flex items-center gap-3 pr-8 md:pr-0">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-rail-mark">
          <Image src={brandMark} alt="" width={28} height={28} unoptimized />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-white">{siteName}</div>
          <div className="text-xs text-rail-muted">內容管理系統</div>
        </div>
        <Link
          href="/"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-rail-text hover:bg-rail-active hover:text-white md:min-h-8"
        >
          前台
        </Link>
      </div>
      <nav className="mt-6 text-sm" aria-label="後台功能">
        <ul className="space-y-1">
          {sections.map((section) => {
            const Icon = ICONS[section.icon];
            const active = section === current;
            return (
              <li key={section.label}>
                <Link
                  href={section.href as never}
                  onClick={onNavigate}
                  aria-current={active ? (pathname === section.href ? "page" : "true") : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 transition-colors ${
                    active ? "bg-rail-active font-semibold text-white" : "text-rail-text hover:bg-rail-active hover:text-white"
                  }`}
                >
                  <Icon className="size-5 shrink-0" aria-hidden="true" />
                  <span>{section.label}</span>
                  {section.unread ? (
                    <span className="ml-auto rounded-full bg-rail-mark px-2 py-0.5 text-xs font-semibold tabular-nums text-rail">
                      {section.unread}<span className="sr-only"> 筆未讀</span>
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="mt-auto border-t border-rail-line pt-4">
        <div className="truncate px-3 text-sm font-semibold text-white">{account.roleName}</div>
        <div className="truncate px-3 text-xs text-rail-muted">{account.email}</div>
        <Link
          href={"/logout?callbackUrl=/login" as never}
          onClick={onNavigate}
          className="mt-2 flex min-h-11 items-center rounded-lg px-3 text-sm text-rail-text hover:bg-rail-active hover:text-white md:min-h-9"
        >
          登出
        </Link>
      </div>
    </>
  );
}

export function AdminSidebar({
  sections,
  account,
  siteName = "後台",
}: {
  sections: AdminNavigationSection[];
  account: { email: string; roleName: string };
  siteName?: string;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  // 開啟時將焦點移入抽屜、Esc 關閉、Tab 於抽屜內循環（基本焦點陷阱）；關閉後焦點還原至觸發按鈕
  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    drawerRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key === "Tab") {
        const drawer = drawerRef.current;
        if (!drawer) return;
        const focusables = drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      trigger?.focus();
    };
  }, [open]);

  // 路由變更時自動關閉抽屜：以 render 期 reset（React 官方
  // adjusting-state-when-props-change 模式）取代 effect 內 setState
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setOpen(false);
  }

  return (
    <>
      {/* 手機版選單按鈕：停在頁面頂端並隨頁面捲走，不蓋住內容 */}
      <PlainButton
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="開啟導覽選單"
        aria-expanded={open}
        aria-controls="admin-mobile-drawer"
        className="absolute left-4 top-4 z-30 grid h-11 w-11 place-items-center rounded-lg border border-line bg-surface text-primary shadow-card md:hidden"
      >
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </PlainButton>

      {/* 桌面版固定側邊欄 */}
      <aside className="admin-rail sticky top-0 hidden h-screen w-56 shrink-0 flex-col overflow-y-auto bg-rail px-3 py-5 md:flex">
        <SidebarNav pathname={pathname} sections={sections} account={account} siteName={siteName} />
      </aside>

      {/* 手機版抽屜 */}
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-primary/40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={drawerRef}
            id="admin-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="後台導覽選單"
            tabIndex={-1}
            className="absolute inset-y-0 left-0 admin-rail flex w-64 max-w-[80%] flex-col overflow-y-auto bg-rail px-3 py-5 outline-hidden"
          >
            <PlainButton
              type="button"
              onClick={() => setOpen(false)}
              aria-label="關閉導覽選單"
              className="absolute right-1 top-4 grid h-11 w-11 place-items-center rounded-lg text-rail-text hover:bg-rail-active hover:text-white"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </PlainButton>
            <SidebarNav
              pathname={pathname}
              onNavigate={() => setOpen(false)}
              sections={sections}
              account={account}
              siteName={siteName}
            />
          </div>
        </div>
      )}
    </>
  );
}
