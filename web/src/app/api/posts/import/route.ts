import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { postsUseCases } from "@/modules/posts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { recordPostChanges } from "@/lib/server/post-audit";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

type ImportPost = {
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  coverImage?: string | null;
  coverImageAlt?: string | null;
  readingTime?: string | null;
  featured?: boolean;
  type?: string;
  status?: string;
  publishedAt?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ogImage?: string | null;
  allowRawHtml?: boolean;
  showRawHtmlToc?: boolean;
  categories?: string[];
  tags?: string[];
  industry?: string | null;
  metrics?: unknown;
  brandName?: string | null;
  brandPublic?: boolean;
  casePeriod?: string | null;
  caseCoverImage?: string | null;
  caseCoverImageAlt?: string | null;
};

/**
 * POST /api/posts/import - 匯入文章
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return guardedRoute(request, "posts:write", "admin.posts.import_failed", async () => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("匯入失敗：無效的 JSON 格式", 400);
    }

    const { posts, mode = "skip" } = (body ?? {}) as {
      posts?: ImportPost[];
      mode?: "skip" | "overwrite";
    };

    if (!Array.isArray(posts) || posts.length === 0) {
      return jsonError("請提供要匯入的文章", 400);
    }

    // Runtime 驗證匯入模式：importPosts 將任何非 skip 值視為覆寫，
    // 未驗證會讓非預期值（如 "replace"）實際覆寫資料卻繞過 import_overwrite 稽核。
    if (mode !== "skip" && mode !== "overwrite") {
      return jsonError("mode 僅支援 skip 或 overwrite", 400);
    }

    const { publicationChanges, ...results } = await postsUseCases.importPosts({ posts, mode, editorId: (await revisionContext()).actorId });
    if (results.created + results.updated > 0) revalidatePublicContent("post.imported");
    if (mode === "overwrite") {
      await recordAuditEventSafely({
        action: "posts.import_overwrite",
        resourceType: "post",
        resourceId: "import",
        summary: {
          affectedCount: results.created + results.updated,
          scope: mode,
          referenceIds: posts.slice(0, 20).map((post) => post.slug),
        },
      });
    }

    for (const { id, ...change } of publicationChanges) await recordPostChanges(id, [change]);

    return jsonOk({
      message: `匯入完成：${results.created} 新增，${results.updated} 更新，${results.skipped} 略過`,
      ...results,
    });
  });
}
