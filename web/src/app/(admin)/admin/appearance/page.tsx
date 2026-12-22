import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LayoutSwitcher } from "@/components/admin/layout-switcher";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { siteAppearanceQueries } from "@/lib/server-queries";

export default async function AdminAppearancePage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "settings:manage"))) return <AdminAccessDenied />;

  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl text-primary">外觀與首頁</h1>
      <LayoutSwitcher activeLayout={await siteAppearanceQueries.getLayout()} />
    </div>
  );
}
