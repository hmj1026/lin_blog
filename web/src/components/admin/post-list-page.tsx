import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { PostListClient } from "@/components/admin/post-list-client";
import { industryQueries, postsQueries } from "@/lib/server-queries";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { displayedPostStatus, normalizeAdminPostListQuery, type PostType } from "@/modules/posts";

type Props = { kind: PostType; searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** 文章與實戰案例共用的後台列表；各自只列出該類型。 */
export async function PostListPage({ kind, searchParams }: Props) {
  const permissions = await requireAdminPage("posts:write");
  if (!permissions) return <AdminAccessDenied />;

  const query = normalizeAdminPostListQuery((await searchParams) ?? {});
  const filters = { ...query, type: kind, industryId: kind === "CASE" ? query.industryId : undefined };
  const [result, categories, tags, industries] = await Promise.all([
    postsQueries.listAdminPosts(filters),
    postsQueries.listAllCategories(),
    postsQueries.listAllTags(),
    kind === "CASE" ? industryQueries.list() : [],
  ]);

  // 轉換為 client 端格式；指標、來源備註與品牌名稱不進列表
  const clientPosts = result.data.map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    type: p.type,
    status: displayedPostStatus(p),
    featured: p.featured,
    allowRawHtml: p.allowRawHtml,
    showRawHtmlToc: p.showRawHtmlToc,
    updatedAt: p.updatedAt.toISOString(),
    publishedAt: p.publishedAt?.toISOString() ?? null,
    deletedAt: p.deletedAt?.toISOString() ?? null,
    categories: p.categories.map((c) => ({ name: c.name })),
    tags: p.tags.map((t) => ({ name: t.name })),
    hasPendingChanges: p.hasPendingChanges,
    industry: p.caseData?.industry?.name ?? null,
    publishBlockedReason: p.status === "SCHEDULED" ? p.caseData?.publishBlockedReason ?? null : null,
  }));

  return (
    <PostListClient
      kind={kind}
      canViewAnalytics={permissions.includes("analytics:view")}
      canManageIndustries={kind === "CASE" && permissions.includes("settings:manage")}
      posts={clientPosts}
      pagination={result.pagination}
      filters={filters}
      categories={categories.filter((category) => !category.deletedAt).map((category) => ({ id: category.id, name: category.name }))}
      tags={tags.filter((tag) => !tag.deletedAt).map((tag) => ({ id: tag.id, name: tag.name }))}
      industries={industries.map(({ id, name, deletedAt }) => ({ id, name: deletedAt ? `${name}（已刪除）` : name }))}
      selectionKey={JSON.stringify(filters)}
    />
  );
}
