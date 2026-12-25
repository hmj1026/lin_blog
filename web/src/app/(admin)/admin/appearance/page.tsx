import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LayoutSwitcher } from "@/components/admin/layout-switcher";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { hideUnreadableTitles } from "@/lib/server/featured-post-titles";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { pageDraftQueries, postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { describeFeaturedCaseProblem } from "@/lib/server/featured-case";
import { SAMPLE_TITLE_MARKER } from "@/modules/posts/client";
import { PAGE_DRAFT_PERMISSIONS, PAGE_PUBLISH_PERMISSION } from "@/modules/page-drafts/client";
import type { Homepage } from "@/modules/site-appearance/client";

export default async function AdminAppearancePage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  const roleId = session.user.roleId;
  if (!roleId) return <AdminAccessDenied />;
  if (!(await roleHasAnyPermission(roleId, PAGE_DRAFT_PERMISSIONS))) return <AdminAccessDenied />;

  // 先讀公開版本號再讀內容：中途有人發布時，基準只會偏舊而多一次確認
  const publicRevision = await pageDraftQueries.publicRevision("homepage");
  const [canPublish, layout, homepage, draft, categories] = await Promise.all([
    roleHasPermission(roleId, PAGE_PUBLISH_PERMISSION),
    siteAppearanceQueries.getLayout(),
    siteAppearanceQueries.getHomepage(),
    pageDraftQueries.get("homepage"),
    postsQueries.listAllCategories(),
  ]);
  const content = (draft?.content ?? homepage) as Homepage;
  const ids = content.sections.find((section) => section.key === "featured")?.postIds ?? [];
  const [choices, canWritePosts] = await Promise.all([
    postsQueries.listFeaturedPostChoices(ids), roleHasPermission(roleId, "posts:write"),
  ]);
  const posts = hideUnreadableTitles(choices, canWritePosts);
  const caseId = content.sections.find((section) => section.key === "cases")?.caseId ?? "";
  const [publicCases, problem, settings] = await Promise.all([
    postsQueries.listPublishedPosts({ type: "CASE" }),
    describeFeaturedCaseProblem(caseId),
    siteSettingsQueries.getDefault(),
  ]);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="外觀與首頁" />
      {canPublish && <LayoutSwitcher activeLayout={layout} />}
      <HomepageEditor initial={homepage}
        draft={draft && { content, revision: draft.revision, editorName: draft.editorName, updatedAt: draft.updatedAt }}
        publicRevision={publicRevision} canPublish={canPublish} previewLayout={layout}
        categories={categories.map(({ id, name, purpose, deletedAt }) => ({ id, name, purpose, active: !deletedAt }))}
        posts={posts}
        cases={publicCases.filter(({ title }) => !title.includes(SAMPLE_TITLE_MARKER)).map(({ id, title }) => ({ id, title }))}
        caseProblem={problem ? { id: caseId, reason: problem } : null}
        casesClosed={settings?.showCases === false} />
    </div>
  );
}
