import { TaxonomyTabs } from "@/components/admin/taxonomy-tabs";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { TagAdminClient } from "@/components/admin/tag-admin-client";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { roleHasPermission } from "@/lib/rbac";
import { postsQueries } from "@/lib/server-queries";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";

export default async function AdminTagsPage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "tags:manage"))) return <AdminAccessDenied />;

  const tags = await postsQueries.listAllTags();
  return (
    <div className="space-y-6">
      <AdminPageHeader title="標籤管理" />
      <TaxonomyTabs current="/admin/tags" permissions={session.user.permissions ?? []} />
      <TagAdminClient
        initialTags={tags.map((t) => ({
          id: t.id,
          slug: t.slug,
          name: t.name,
          postCount: t.postCount ?? 0,
          deletedAt: t.deletedAt ? t.deletedAt.toISOString() : null,
          mergedInto: t.mergedInto,
        }))}
      />
    </div>
  );
}
