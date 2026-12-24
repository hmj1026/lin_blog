import { notFound, redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPostForm } from "@/components/admin/post-form";
import { getSession } from "@/lib/auth";
import { formatLocalDateTimeInput } from "@/lib/format";
import { roleHasPermission } from "@/lib/rbac";
import { industryQueries, postsQueries } from "@/lib/server-queries";
import type { PostType } from "@/modules/posts";

const ADMIN_PATHS: Record<PostType, string> = { ARTICLE: "/admin/posts", CASE: "/admin/cases" };

/** 文章與實戰案例共用的編輯頁；沒有 `id` 代表新增。網址與內容類型不符時導向正確的畫面。 */
export async function PostEditorPage({ kind, id }: { kind: PostType; id?: string }) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "posts:write"))) return <AdminAccessDenied />;

  const [post, categories, tags, industries] = await Promise.all([
    id ? postsQueries.getPostById(id) : null,
    postsQueries.listActiveCategories(),
    postsQueries.listActiveTags(),
    industryQueries.list(),
  ]);
  if (id && !post) return notFound();
  if (post && post.type !== kind) redirect(`${ADMIN_PATHS[post.type]}/${post.id}`);

  const caseData = post?.caseData;
  // 只提供啟用中的產業；文章目前使用的停用或已刪除產業仍列出，儲存時才不會遺失
  const industryOptions = industries
    .filter((industry) => (industry.enabled && !industry.deletedAt) || industry.id === caseData?.industryId)
    .map(({ id, name, enabled, deletedAt }) => ({ id, name: deletedAt ? `${name}（已刪除）` : enabled ? name : `${name}（已停用）` }));

  return (
    <AdminPostForm
      mode={post ? "edit" : "create"}
      postId={post?.id}
      categories={categories.map((c) => ({ id: c.id, name: c.name, purpose: c.purpose }))}
      tags={tags.map((t) => ({ id: t.id, name: t.name }))}
      industries={industryOptions}
      publishBlockedReason={post?.status === "SCHEDULED" ? caseData?.publishBlockedReason : null}
      initial={{
        slug: post?.slug ?? "",
        title: post?.title ?? "",
        excerpt: post?.excerpt ?? "",
        content: post?.content ?? "<p></p>",
        coverImage: post?.coverImage ?? null,
        coverImageAlt: post?.coverImageAlt,
        readingTime: post?.readingTime ?? null,
        featured: post?.featured ?? false,
        allowRawHtml: post?.allowRawHtml ?? false,
        showRawHtmlToc: post?.showRawHtmlToc ?? false,
        type: post?.type ?? kind,
        status: post?.status ?? "DRAFT",
        publishedAt: post?.publishedAt ? formatLocalDateTimeInput(new Date(post.publishedAt)) : "",
        categoryIds: post?.categories.map((c) => c.id) ?? [],
        tagIds: post?.tags.map((t) => t.id) ?? [],
        seoTitle: post?.seoTitle ?? null,
        seoDescription: post?.seoDescription ?? null,
        ogImage: post?.ogImage ?? null,
        updatedAt: post?.updatedAt ? new Date(post.updatedAt).toISOString() : null,
        industryId: caseData?.industryId ?? null,
        metrics: caseData?.metrics ?? [],
        brandName: caseData?.brandName ?? null,
        brandPublic: caseData?.brandPublic ?? false,
      }}
    />
  );
}
