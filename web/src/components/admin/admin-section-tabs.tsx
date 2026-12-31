"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { findCurrentTab, type AdminNavigationSection } from "@/lib/admin-navigation";

/** 目前選單底下的頁籤；只剩一頁時不顯示。放不下時在自己的區域內橫向捲動。 */
export function AdminSectionTabs({ sections }: { sections: AdminNavigationSection[] }) {
  const pathname = usePathname();
  const current = findCurrentTab(sections, pathname);
  const href = current?.tab.href;
  const listRef = useRef<HTMLUListElement>(null);

  // 讓目前頁籤留在可視範圍；只捲動頁籤列，不影響整頁位置
  useEffect(() => {
    const list = listRef.current;
    const tab = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && tab) list.scrollLeft = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
  }, [href]);

  if (!current || current.section.tabs.length < 2) return null;
  return (
    <nav aria-label={current.section.label} className="mb-6">
      <ul ref={listRef} className="admin-tabs relative flex overflow-x-auto border-b border-line">
        {current.section.tabs.map((tab) => (
          <li key={tab.href} className="shrink-0">
            <Link
              href={tab.href as never}
              aria-current={tab.href === href ? (pathname === href ? "page" : "true") : undefined}
              className={`inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-4 text-sm font-semibold ${
                tab.href === href ? "border-brand text-purple" : "border-transparent text-base-300 hover:text-primary"
              }`}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
