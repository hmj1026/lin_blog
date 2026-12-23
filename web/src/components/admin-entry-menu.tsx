"use client";

import Link from "next/link";
import type { AdminEntry } from "@/hooks/use-admin-entry";

/** 頭像文字與角色名稱。 */
function describe({ email, roleName }: AdminEntry) {
  return { adminInitial: email?.[0]?.toUpperCase() ?? "", roleLabel: roleName?.trim() || "管理者" };
}

/** 桌機頁首的管理員下拉選單。 */
export function AdminEntryMenu({ adminUser }: { adminUser: AdminEntry }) {
  const { adminInitial, roleLabel } = describe(adminUser);
  return (
    <details className="group relative">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-full border border-line bg-base-50/80 px-3 py-2 shadow-card transition hover:border-primary/30 hover:bg-white/60 dark:bg-base-100/70 dark:hover:bg-base-75/60 [&::-webkit-details-marker]:hidden">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-accent-500 to-orange-400 text-xs font-semibold text-white shadow-card">
          {adminInitial || "A"}
        </div>
        <div className="flex flex-col leading-tight">
          <div className="hidden max-w-[160px] truncate text-xs font-semibold text-primary 2xl:block" title={adminUser.email}>
            {adminUser.email}
          </div>
          <div className="max-w-[160px] truncate text-xs text-base-300 dark:text-base-600">{roleLabel}</div>
        </div>
        <svg
          className="h-3 w-3 text-base-300 transition group-open:rotate-180 dark:text-base-600"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.24a.75.75 0 01-1.06 0L5.21 8.29a.75.75 0 01.02-1.08z"
            clipRule="evenodd"
          />
        </svg>
      </summary>
      <div className="absolute right-0 z-50 mt-3 w-64 rounded-2xl border border-line bg-white p-4 shadow-soft dark:bg-base-100">
        <div className="text-sm font-semibold text-primary">{adminUser.email}</div>
        <div className="text-xs text-base-300 dark:text-base-600">{roleLabel}</div>
        <div className="mt-4 grid gap-2">
          <Link
            href="/admin"
            className="rounded-full border border-line px-4 py-2 text-xs font-semibold text-primary text-center transition hover:border-primary/30 hover:bg-base-50"
          >
            後台
          </Link>
          <Link
            href="/logout?callbackUrl=/"
            className="rounded-full border border-line px-4 py-2 text-xs font-semibold text-primary text-center transition hover:border-primary/30 hover:bg-base-50"
          >
            登出
          </Link>
        </div>
      </div>
    </details>
  );
}

/** 手機選單內的管理員入口。 */
export function AdminEntryPanel({ adminUser }: { adminUser: AdminEntry }) {
  const { adminInitial, roleLabel } = describe(adminUser);
  return (
    <div className="rounded-2xl border border-line bg-base-50 px-4 py-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-accent-500 to-orange-400 text-sm font-semibold text-white shadow-card">
          {adminInitial || "A"}
        </div>
        <div>
          <div className="text-sm font-semibold text-primary">{adminUser.email}</div>
          <div className="text-xs text-base-300 dark:text-base-600">{roleLabel}</div>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href="/admin"
          className="rounded-full border border-line px-4 py-3 text-sm font-semibold text-primary text-center"
        >
          後台
        </Link>
        <Link
          href="/logout?callbackUrl=/"
          className="rounded-full border border-line px-4 py-3 text-sm font-semibold text-primary text-center"
        >
          登出
        </Link>
      </div>
    </div>
  );
}
