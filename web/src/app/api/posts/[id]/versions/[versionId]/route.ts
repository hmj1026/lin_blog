import { handleApiError, jsonOk, jsonError, requirePermission } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { postsQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { privateNoStore } from "@/lib/server/private-no-store";

type RouteContext = { params: Promise<{ id: string; versionId: string }> };

export const dynamic = "force-dynamic";

/**
 * GET /api/posts/[id]/versions/[versionId] - 取得版本詳情
 */
export async function GET(request: Request, context: RouteContext) {
  const authError = await requirePermission("posts:write");
  if (authError) return authError;

  const { id, versionId } = await context.params;

  const version = await postsQueries.getPostVersion(id, versionId);
  if (!version) return jsonError("版本不存在", 404);

  // snapshot 含未公開的案例資料
  return privateNoStore(jsonOk({
    id: version.id,
    title: version.title,
    excerpt: version.excerpt,
    content: version.content,
    allowRawHtml: version.allowRawHtml,
    showRawHtmlToc: version.showRawHtmlToc,
    snapshot: version.snapshot,
    editorName: version.editor?.name || version.editor?.email || "Unknown",
    createdAt: version.createdAt.toISOString(),
  }));
}

/**
 * POST /api/posts/[id]/versions/[versionId]/restore - 還原到指定版本
 */
export async function POST(request: Request, context: RouteContext) {
  const authError = await requireAdminMutation(request, "posts:write");
  if (authError) return authError;

  const session = await getSession();
  const { id, versionId } = await context.params;

  try {
    const restored = await postsUseCases.restorePostVersion(id, versionId, session?.user?.id ?? null);
    if (!restored.ok) {
      if (restored.error === "conflict") {
        return jsonError("文章已被其他人更新，請重新整理後再試", 409);
      }
      return jsonError(restored.error === "post-not-found" ? "文章不存在" : "版本不存在", 404);
    }

    revalidatePublicContent("post.version_restored");
    return jsonOk({ message: "已還原到選定版本", skippedCategories: restored.skippedCategories, skippedTags: restored.skippedTags, warnings: restored.warnings });
  } catch (error) {
    // 版本引用的圖片已刪除時，回報原因而非 500
    return handleApiError(error);
  }
}
