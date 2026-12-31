import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { postsQueries } from "@/lib/server-queries";
import { readJsonObject } from "@/lib/server/read-json";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { revalidatePublicContent } from "@/lib/server/public-cache";

type RouteContext = { params: Promise<{ id: string; versionId: string }> };

export const dynamic = "force-dynamic";

/**
 * GET /api/posts/[id]/versions/[versionId] - 取得版本詳情
 */
export async function GET(request: Request, context: RouteContext) {
  return guardedRoute(request, "posts:write", "admin.posts.versions.detail_failed", async () => {
    const { id, versionId } = await context.params;

    const version = await postsQueries.getPostVersion(id, versionId);
    if (!version) return jsonError("版本不存在", 404);

    // snapshot 含未公開的案例資料
    return jsonOk({
      id: version.id,
      title: version.title,
      excerpt: version.excerpt,
      content: version.content,
      allowRawHtml: version.allowRawHtml,
      showRawHtmlToc: version.showRawHtmlToc,
      snapshot: version.snapshot,
      editorName: version.editor?.name || version.editor?.email || "Unknown",
      createdAt: version.createdAt.toISOString(),
    });
  });
}

/**
 * POST /api/posts/[id]/versions/[versionId] - 還原到指定版本
 *
 * 公開中的文章還原到未發布的變更；`draftRevision` 是同意取代的變更修訂號，沒有變更時為 0。
 */
export async function POST(request: Request, context: RouteContext) {
  return guardedRoute(request, "posts:write", "admin.posts.versions.restore_failed", async () => {
    const session = await getSession();
    const { id, versionId } = await context.params;

    const editorId = session?.user?.id ?? null;

    const restored = await postsUseCases.restorePostVersion(id, versionId, editorId);
    if (!restored.ok) {
      if (restored.error === "public") {
        const report = await postDraftUseCases.restoreVersion(id, versionId, await readJsonObject(request), editorId);
        return jsonOk({ message: "已還原到未發布的變更，發布後訪客才看得到", ...report });
      }
      if (restored.error === "conflict") {
        return jsonError("文章已被其他人更新，請重新整理後再試", 409);
      }
      return jsonError(restored.error === "post-not-found" ? "文章不存在" : "版本不存在", 404);
    }

    revalidatePublicContent("post.version_restored");
    return jsonOk({ message: "已還原到選定版本", skippedCategories: restored.skippedCategories, skippedTags: restored.skippedTags, warnings: restored.warnings });
  });
}
