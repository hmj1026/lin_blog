import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { PAGE_DRAFT_PERMISSIONS } from "@/modules/page-drafts/client";
import { postsQueries } from "@/lib/server-queries";
import { parseSearchPage } from "@/modules/discovery/application/parse-search-page";
import { isReadablePost } from "@/modules/posts";

/** 精選候選清單只提供目前可公開閱讀的文章標題與識別碼。 */
export async function GET(request: Request) {
  return guardedRoute(request, { any: PAGE_DRAFT_PERMISSIONS }, "admin.site_appearance.featured_posts.list_failed", async () => {
    const params = new URL(request.url).searchParams;
    const query = params.get("query")?.trim();
    if (!query) return jsonOk({ items: [], totalPages: 0 });

    const result = await postsQueries.listAdminPosts({
      query, page: parseSearchPage(params.get("page")), pageSize: 10,
      sort: "published-desc", deleted: false, type: "ARTICLE", status: "PUBLISHED",
    });
    return jsonOk({
      items: result.data.filter(post => isReadablePost(post, { allowDraft: false })).map(({ id, title }) => ({ id, title })),
      totalPages: result.pagination.totalPages,
    });
  });
}
