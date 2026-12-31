import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { sitePagesQueries } from "@/lib/server-queries";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { CollaborationEditor } from "@/components/admin/content-editor/fixed-page-editor";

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
  return <CollaborationEditor initial={page} />;
}
