import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { InquiryTabs } from "@/components/admin/inquiry-tabs";
import { InquiryTypeList } from "@/components/admin/inquiry-type-list";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { inquiryQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

export default async function AdminInquiryTypesPage() {
  const permissions = await requireAdminPage("settings:manage");
  if (!permissions) return <AdminAccessDenied />;

  const types = await inquiryQueries.listTypes();

  return (
    <div className="space-y-6">
      <AdminPageHeader title="邀約類型" description="表單只提供啟用中的類型，順序與清單相同。「表單欄位」決定訪客選這個類型時多出哪些選填欄位。" />
      <InquiryTabs current="/admin/inquiries/types" permissions={permissions} />
      <InquiryTypeList items={types.map(({ id, name, slug, hint, fieldGroup, enabled, deletedAt }) => (
        { id, name, slug, hint, fieldGroup, enabled, deletedAt: deletedAt?.toISOString() ?? null }
      ))} />
    </div>
  );
}
