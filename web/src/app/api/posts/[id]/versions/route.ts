import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { postsQueries } from "@/lib/server-queries";

type RouteContext = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

/**
 * GET /api/posts/[id]/versions - 取得文章版本列表
 */
export async function GET(request: Request, context: RouteContext) {
  return guardedRoute(request, "posts:write", "admin.posts.versions.list_failed", async () => {
    const { id } = await context.params;

    const result = await postsQueries.listPostVersions(id);
    if (!result) return jsonError("文章不存在", 404);
    const { versions } = result;

    return jsonOk(
      versions.map((v) => ({
        id: v.id,
        title: v.title,
        excerptPreview: v.excerpt.slice(0, 100),
        editorName: v.editor?.name || v.editor?.email || "Unknown",
        createdAt: v.createdAt.toISOString(),
      }))
    );
  });
}
