import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LayoutSwitcher } from "@/components/admin/layout-switcher";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { postsQueries, siteAppearanceQueries } from "@/lib/server-queries";

export default async function AdminAppearancePage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "settings:manage"))) return <AdminAccessDenied />;

  const [layout, homepage, categories] = await Promise.all([
    siteAppearanceQueries.getLayout(), siteAppearanceQueries.getHomepage(), postsQueries.listAllCategories(),
  ]);
  const ids = homepage.sections.find(section => section.key === "featured")?.postIds ?? [];
  const posts = await postsQueries.listFeaturedPostChoices(ids);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="外觀與首頁" />
      <LayoutSwitcher activeLayout={layout} />
      <HomepageEditor initial={homepage}
        categories={categories.map(({ id, name, purpose, deletedAt }) => ({ id, name, purpose, active: !deletedAt }))}
        posts={posts} />
    </div>
  );
}
