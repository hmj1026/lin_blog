import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { pageDraftQueries, sitePagesQueries } from "@/lib/server-queries";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { CollaborationEditor } from "@/components/admin/content-editor/fixed-page-editor";
import { PAGE_DRAFT_PERMISSIONS, PAGE_PUBLISH_PERMISSION } from "@/modules/page-drafts/client";
import type { SitePageRecord } from "@/modules/site-pages";

export const dynamic = "force-dynamic";

export default async function AdminCollaborationPage() {
  const session = await getSession();
  if (!session?.user?.email) {
    redirect("/login");
  }
  const roleId = session.user.roleId;
  if (!roleId) return <AdminAccessDenied />;
  if (!(await roleHasAnyPermission(roleId, PAGE_DRAFT_PERMISSIONS))) return <AdminAccessDenied />;

  // 先讀公開版本號再讀內容：中途有人發布時，基準只會偏舊而多一次確認
  const publicRevision = await pageDraftQueries.publicRevision("collaboration");
  const [canPublish, draft, page] = await Promise.all([
    roleHasPermission(roleId, PAGE_PUBLISH_PERMISSION),
    pageDraftQueries.get("collaboration"),
    sitePagesQueries.getCollaboration(),
  ]);
  return (
    <CollaborationEditor
      canPublish={canPublish}
      publicRevision={publicRevision}
      draft={draft && {
        content: draft.content as SitePageRecord,
        revision: draft.revision,
        editorName: draft.editorName,
        updatedAt: draft.updatedAt,
      }}
      initial={page}
    />
  );
}
