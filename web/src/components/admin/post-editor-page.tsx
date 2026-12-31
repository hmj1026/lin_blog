import { notFound, redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPostForm } from "@/components/admin/post-form";
import { formatTaipeiDateTimeInput } from "@/lib/format";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { industryQueries, postDraftQueries, postsQueries } from "@/lib/server-queries";
import { isReadablePost, type PostType } from "@/modules/posts";

const ADMIN_PATHS: Record<PostType, string> = { ARTICLE: "/admin/posts", CASE: "/admin/cases" };

/** 文章與實戰案例共用的編輯頁；沒有 `id` 代表新增。網址與內容類型不符時導向正確的畫面。 */
export async function PostEditorPage({ kind, id }: { kind: PostType; id?: string }) {
  if (!(await requireAdminPage("posts:write"))) return <AdminAccessDenied />;

  const [post, categories, tags, industries] = await Promise.all([
    id ? postsQueries.getPostById(id) : null,
    postsQueries.listActiveCategories(),
    postsQueries.listActiveTags(),
    industryQueries.list(),
  ]);
  if (id && !post) return notFound();
  if (post && post.type !== kind) redirect(`${ADMIN_PATHS[post.type]}/${post.id}` as never);

  const live = post && isReadablePost(post, { allowDraft: false }) ? post : null;
  const storedDraft = post && await postDraftQueries.get(post.id);
  const draftMeta = storedDraft && { revision: storedDraft.revision, editorName: storedDraft.editorName, updatedAt: storedDraft.updatedAt };
  const draft = live && storedDraft;
  const publicCase = post?.caseData;
  // 公開中的文章接續編輯未發布的變更
  const source = post && {
    ...post, ...publicCase, categoryIds: post.categories.map(({ id }) => id), tagIds: post.tags.map(({ id }) => id),
    ...draft?.content,
  };
  // 只提供啟用中的產業；文章目前使用的停用或已刪除產業仍列出，儲存時才不會遺失
  const industryOptions = industries
    .filter((industry) => (industry.enabled && !industry.deletedAt) || industry.id === publicCase?.industryId || industry.id === source?.industryId)
    .map(({ id, name, enabled, deletedAt }) => ({ id, name: deletedAt ? `${name}（已刪除）` : enabled ? name : `${name}（已停用）` }));

  return (
    <AdminPostForm
      mode={post ? "edit" : "create"}
      postId={post?.id}
      categories={categories.map((c) => ({ id: c.id, name: c.name, purpose: c.purpose }))}
      tags={tags.map((t) => ({ id: t.id, name: t.name }))}
      industries={industryOptions}
      publishBlockedReason={post?.status === "SCHEDULED" ? publicCase?.publishBlockedReason : null}
      live={live ? {
        slug: live.slug,
        type: live.type,
        publicRevision: live.updatedAt.getTime(),
        draft: draftMeta,
        disclosure: {
          metrics: live.caseData.metrics, casePeriod: live.caseData.casePeriod,
          brandName: live.caseData.brandName, brandPublic: live.caseData.brandPublic,
        },
      } : undefined}
      leftoverDraft={live ? null : draftMeta}
      initial={{
        slug: source?.slug ?? "",
        title: source?.title ?? "",
        excerpt: source?.excerpt ?? "",
        content: source?.content ?? "<p></p>",
        coverImage: source?.coverImage ?? null,
        coverImageAlt: source?.coverImageAlt,
        readingTime: source?.readingTime ?? null,
        featured: post?.featured ?? false,
        allowRawHtml: source?.allowRawHtml ?? false,
        showRawHtmlToc: source?.showRawHtmlToc ?? false,
        type: source?.type ?? kind,
        status: post?.status ?? "DRAFT",
        publishedAt: source?.publishedAt ? formatTaipeiDateTimeInput(new Date(source.publishedAt)) : "",
        categoryIds: source?.categoryIds ?? [],
        tagIds: source?.tagIds ?? [],
        seoTitle: source?.seoTitle ?? null,
        seoDescription: source?.seoDescription ?? null,
        ogImage: source?.ogImage ?? null,
        updatedAt: post?.updatedAt ? new Date(post.updatedAt).toISOString() : null,
        industryId: source?.industryId ?? null,
        metrics: source?.metrics ?? publicCase?.metrics ?? [],
        unreadableMetrics: draft?.content.metrics ? 0 : publicCase?.unreadableMetrics ?? 0,
        brandName: source?.brandName ?? null,
        brandPublic: source?.brandPublic ?? false,
        casePeriod: source?.casePeriod ?? null,
        caseCoverImage: source?.caseCoverImage ?? null,
        caseCoverImageAlt: source?.caseCoverImageAlt ?? null,
      }}
    />
  );
}
