import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { IndustryList } from "@/components/admin/industry-list";
import { buttonStyles } from "@/components/ui/button-styles";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { industryQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

export default async function AdminIndustriesPage() {
  const permissions = await requireAdminPage("settings:manage");
  if (!permissions) return <AdminAccessDenied />;

  const industries = await industryQueries.list();

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="案例產業"
        description="案例只能選用啟用中的產業，前台篩選順序與清單相同。"
        actions={permissions.includes("posts:write")
          ? <Link href="/admin/cases" className={buttonStyles({ variant: "secondary" })}>返回實戰案例</Link>
          : undefined}
      />
      <IndustryList items={industries.map(({ id, name, slug, enabled, caseCount, deletedAt }) => (
        { id, name, slug, enabled, caseCount, deletedAt: deletedAt?.toISOString() ?? null }
      ))} />
    </div>
  );
}
