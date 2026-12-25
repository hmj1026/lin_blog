import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { pageDraftQueries, siteSettingsQueries } from "@/lib/server-queries";
import { AboutEditorForm } from "@/components/admin/about-editor-form";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { PAGE_DRAFT_PERMISSIONS, PAGE_PUBLISH_PERMISSION } from "@/modules/page-drafts/client";

export const dynamic = "force-dynamic";

type AboutDraft = {
  aboutTitle: string | null;
  aboutContent: string | null;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
  aboutSeoTitle: string | null;
  aboutSeoDescription: string | null;
  aboutHideTitle: boolean;
};

export default async function AdminAboutPage() {
  const session = await getSession();
  if (!session?.user?.email) {
    redirect("/login");
  }
  const roleId = session.user.roleId;
  if (!roleId) return <AdminAccessDenied />;
  if (!(await roleHasAnyPermission(roleId, PAGE_DRAFT_PERMISSIONS))) return <AdminAccessDenied />;

  // 先讀公開版本號再讀內容：中途有人發布時，基準只會偏舊而多一次確認
  const publicRevision = await pageDraftQueries.publicRevision("about");
  const [canPublish, draft, settings] = await Promise.all([
    roleHasPermission(roleId, PAGE_PUBLISH_PERMISSION),
    pageDraftQueries.get("about"),
    siteSettingsQueries.getOrCreateDefault(),
  ]);
  return (
    <AboutEditorForm
      canPublish={canPublish}
      publicRevision={publicRevision}
      draft={draft && {
        content: draft.content as AboutDraft,
        revision: draft.revision,
        editorName: draft.editorName,
        updatedAt: draft.updatedAt,
      }}
      initial={{
        aboutTitle: settings.aboutTitle,
        aboutContent: settings.aboutContent,
        aboutAllowRawHtml: settings.aboutAllowRawHtml,
        aboutShowRawHtmlToc: settings.aboutShowRawHtmlToc,
        aboutSeoTitle: settings.aboutSeoTitle,
        aboutSeoDescription: settings.aboutSeoDescription,
        aboutHideTitle: settings.aboutHideTitle,
      }}
    />
  );
}
