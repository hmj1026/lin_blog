import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { ClassicCopyForm, type ClassicCopyValues } from "@/components/admin/classic-copy-form";
import { getSession } from "@/lib/auth";
import { extractReferencedUploadIds } from "@/lib/media-reference-lock";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { isAppearanceTab } from "@/components/admin/homepage/appearance-tab-keys";
import {
  adminToolQueries, mediaQueries, pageDraftQueries, postsQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries,
} from "@/lib/server-queries";
import { describeFeaturedCaseProblem, hideUnreadableTitles } from "@/lib/server/storefront";
import { isReadablePost } from "@/modules/posts";
import { isEligibleFeaturedCase } from "@/modules/site-appearance";
import { PAGE_DRAFT_PERMISSIONS, PAGE_PUBLISH_PERMISSION } from "@/modules/page-drafts/client";
import { mergeLayoutContent, publicPageSwitches, SITE_LAYOUT_REGISTRY, type Homepage } from "@/modules/site-appearance/client";

/** 只把經典版文案需要的欄位交給瀏覽器。 */
function pickClassicCopy(settings: ClassicCopyValues): ClassicCopyValues {
  const {
    heroBadge, heroTitle, heroSubtitle, heroImage, featuredTitle, featuredDesc,
    categoriesTitle, categoriesDesc, latestTitle, latestDesc,
  } = settings;
  return {
    heroBadge, heroTitle, heroSubtitle, heroImage, featuredTitle, featuredDesc,
    categoriesTitle, categoriesDesc, latestTitle, latestDesc,
  };
}

/** 版面圖片引用的媒體中，媒體庫已沒有的網址（例如還原舊版本帶回已刪除的圖片）。 */
async function findMissingImages(placements: Homepage["placements"]): Promise<string[]> {
  const images = [...new Set(Object.values(placements ?? {}).map(({ image }) => image))];
  const missing = await Promise.all(images.map(async (image) => {
    const uploads = await Promise.all(extractReferencedUploadIds([image]).map((id) => mediaQueries.getUploadById(id)));
    return uploads.some((upload) => !upload || upload.deletedAt) ? image : null;
  }));
  return missing.filter((image) => image !== null);
}

/** 可放版面圖片的公開服務，以及只在服務項目草稿裡、尚未公開的上架服務名稱。 */
async function readServices() {
  const [services, draft] = await Promise.all([sitePagesQueries.listOpenServices(), pageDraftQueries.get("services")]);
  const open = new Set(services.map(({ id }) => id));
  const drafted = (draft?.content as { services?: Array<{ id: string; name: string; enabled: boolean }> } | undefined)?.services ?? [];
  return {
    services,
    unpublishedServices: drafted.filter(({ id, name, enabled }) => enabled && name && !open.has(id)).map(({ name }) => name),
  };
}

/** 首頁工具箱可挑選的工具；沒有文章權限時不帶出未上架工具的名稱。 */
async function readTools(canWritePosts: boolean) {
  return (await adminToolQueries.list()).map(({ id, published, content }) => {
    const { name } = content as { name?: unknown };
    const shown = (published || canWritePosts) && typeof name === "string" && name ? name : "未公開的工具";
    return { id, published, name: shown };
  });
}

export default async function AdminAppearancePage({ searchParams }: { searchParams?: Promise<{ tab?: string }> } = {}) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  const roleId = session.user.roleId;
  if (!roleId) return <AdminAccessDenied />;
  if (!(await roleHasAnyPermission(roleId, PAGE_DRAFT_PERMISSIONS))) return <AdminAccessDenied />;

  // 先讀公開版本號再讀內容：中途有人發布時，基準只會偏舊而多一次確認
  const publicRevision = await pageDraftQueries.publicRevision("homepage");
  const [canPublish, publicLayout, homepage, draft, categories, serviceChoices, params] = await Promise.all([
    roleHasPermission(roleId, PAGE_PUBLISH_PERMISSION),
    siteAppearanceQueries.getLayoutContent(),
    siteAppearanceQueries.getHomepage(),
    pageDraftQueries.get("homepage"),
    postsQueries.listAllCategories(),
    readServices(),
    searchParams,
  ]);
  const content = (draft?.content ?? homepage) as Homepage;
  const ids = content.sections.find((section) => section.key === "featured")?.postIds ?? [];
  const [choices, canWritePosts] = await Promise.all([
    postsQueries.listFeaturedPostChoices(ids), roleHasPermission(roleId, "posts:write"),
  ]);
  const posts = hideUnreadableTitles(choices, canWritePosts);
  const tools = await readTools(canWritePosts);
  const caseId = content.sections.find((section) => section.key === "cases")?.caseId ?? "";
  const [publicCases, problem, settings, missingImages] = await Promise.all([
    postsQueries.listPublishedPosts({ type: "CASE" }),
    describeFeaturedCaseProblem(caseId),
    // 經典版文案只給可發布的人；需要完整的預設值
    canPublish ? siteSettingsQueries.getOrCreateDefault() : siteSettingsQueries.getDefault(),
    findMissingImages(mergeLayoutContent(publicLayout, content).placements),
  ]);

  // 舊草稿沒有頁面開關，沿用公開的值
  const switches = publicPageSwitches(settings);
  const classic = canPublish && settings
    ? <ClassicCopyForm initialSettings={pickClassicCopy(settings)} active={!SITE_LAYOUT_REGISTRY[publicLayout.layout].usesHomepage} />
    : null;

  return (
    <div className="space-y-6">
      <AdminPageHeader title="外觀與首頁" />
      <HomepageEditor initial={{ ...homepage, ...switches }}
        draft={draft && { content: { ...switches, ...content }, revision: draft.revision, editorName: draft.editorName, updatedAt: draft.updatedAt }}
        publicRevision={publicRevision} canPublish={canPublish} publicLayout={publicLayout}
        initialTab={isAppearanceTab(params?.tab) ? params.tab : "home"}
        categories={categories.map(({ id, name, purpose, deletedAt }) => ({ id, name, purpose, active: !deletedAt }))}
        posts={posts}
        cases={publicCases.filter((post) => isEligibleFeaturedCase(post, isReadablePost)).map(({ id, title }) => ({ id, title }))}
        caseProblem={problem ? { id: caseId, reason: problem } : null}
        {...serviceChoices} tools={tools} missingImages={missingImages} classic={classic}
        newsletterClosed={!settings?.showNewsletter} />
    </div>
  );
}
