import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { fixedPages } from "@/lib/admin-navigation";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";

/** 各固定頁面目前是否公開。 */
const IS_PUBLIC: Record<string, () => Promise<boolean>> = {
  "/admin/about": async () => (await siteSettingsQueries.getDefault())?.showAbout ?? false,
  "/admin/services": async () => (await sitePagesQueries.getServices()).published,
  "/admin/collaboration": async () => (await sitePagesQueries.getCollaboration()).published,
};

export default async function AdminFixedPagesPage() {
  const editable = fixedPages((await requireAdminPage("admin:access")) ?? []);
  if (editable.length === 0) return <AdminAccessDenied />;

  const pages = await Promise.all(editable.map(async (page) => ({ ...page, isPublic: await IS_PUBLIC[page.href]() })));

  return (
    <div className="space-y-6">
      <AdminPageHeader title="固定頁面" description="網址固定、不列在文章裡的頁面。" />
      <ul className="admin-card divide-y divide-line px-5">
        {pages.map(({ href, label, isPublic }) => (
          <li key={href} className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2">
            <Link href={href as never} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">{label}</Link>
            <StatusBadge tone={isPublic ? "success" : "neutral"}>{isPublic ? "前台已啟用" : "前台未啟用"}</StatusBadge>
          </li>
        ))}
        {/* 內容與同意聲明版本綁定，只提供檢視 */}
        <li className="flex min-h-14 flex-wrap items-center justify-between gap-3 py-2">
          <a href="/privacy" target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">隱私權說明（開新分頁）</a>
          <span className="text-sm text-base-300">修改需由工程師處理，後台不提供編輯</span>
        </li>
      </ul>
    </div>
  );
}
