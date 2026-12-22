import { CategoryAdminClient } from "@/components/admin/category-admin-client";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { sessionHasPermission } from "@/lib/rbac";
import { postsQueries } from "@/lib/server-queries";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";

export default async function AdminCategoriesPage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!sessionHasPermission(session, "categories:manage")) return <AdminAccessDenied />;

  const categories = await postsQueries.listAllCategories();
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl text-primary">分類管理</h1>
      <CategoryAdminClient
        initialCategories={categories.map((c) => ({
          id: c.id,
          purpose: c.purpose,
          slug: c.slug,
          name: c.name,
          showInNav: c.showInNav,
          navOrder: c.navOrder,
          postCount: c.postCount ?? 0,
          deletedAt: c.deletedAt ? c.deletedAt.toISOString() : null,
        }))}
      />
    </div>
  );
}
