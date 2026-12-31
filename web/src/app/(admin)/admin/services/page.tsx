import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { ServicesEditor } from "@/components/admin/services/services-editor";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { pageDraftQueries, postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { describeFeaturedCaseProblem } from "@/lib/server/storefront";
import { PAGE_DRAFT_PERMISSIONS, PAGE_PUBLISH_PERMISSION } from "@/modules/page-drafts/client";
import { isReadablePost } from "@/modules/posts";
import { isEligibleFeaturedCase } from "@/modules/site-appearance";
import { publicPageSwitches } from "@/modules/site-appearance/client";
import type { ServicesPage } from "@/modules/site-pages";

export const dynamic = "force-dynamic";

export default async function AdminServicesPage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  const roleId = session.user.roleId;
  if (!roleId) return <AdminAccessDenied />;
  if (!(await roleHasAnyPermission(roleId, PAGE_DRAFT_PERMISSIONS))) return <AdminAccessDenied />;

  // 先讀公開版本號再讀內容：中途有人發布時，基準只會偏舊而多一次確認
  const publicRevision = await pageDraftQueries.publicRevision("services");
  const [canPublish, draft, page, publicCases, settings] = await Promise.all([
    roleHasPermission(roleId, PAGE_PUBLISH_PERMISSION),
    pageDraftQueries.get("services"),
    sitePagesQueries.getServices(),
    postsQueries.listPublishedPosts({ type: "CASE" }),
    siteSettingsQueries.getDefault(),
  ]);
  const content = draft?.content as ServicesPage | undefined;
  const caseId = (content ?? page).caseId;
  const problem = await describeFeaturedCaseProblem(caseId);
  return (
    <ServicesEditor
      canPublish={canPublish}
      publicRevision={publicRevision}
      draft={draft && { content: content!, revision: draft.revision, editorName: draft.editorName, updatedAt: draft.updatedAt }}
      initial={page}
      cases={publicCases.filter((post) => isEligibleFeaturedCase(post, isReadablePost)).map(({ id, title }) => ({ id, title }))}
      caseProblem={problem ? { id: caseId, reason: problem } : null}
      casesClosed={!publicPageSwitches(settings).showCases}
    />
  );
}
