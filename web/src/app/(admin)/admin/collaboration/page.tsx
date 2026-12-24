import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { sitePagesQueries } from "@/lib/server-queries";
import { SitePageEditor } from "@/components/admin/about-editor-form";
import { InquiryTabs } from "@/components/admin/inquiry-tabs";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";

export const dynamic = "force-dynamic";

export default async function AdminCollaborationPage() {
  const session = await getSession();
  if (!session?.user?.email) {
    redirect("/login");
  }
  const roleId = session.user.roleId;
  if (!roleId) return <AdminAccessDenied />;
  const canManage = await roleHasPermission(roleId, "settings:manage");
  if (!canManage) return <AdminAccessDenied />;

  const page = await sitePagesQueries.getCollaboration();
  return (
    <div className="space-y-6">
      <InquiryTabs current="/admin/collaboration" permissions={session.user.permissions ?? []} />
      <SitePageEditor page="collaboration" initial={page} />
    </div>
  );
}
