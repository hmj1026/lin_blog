import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { z } from "zod";
import { postApiSchema, parsePostApiInput } from "@/lib/validations/post.schema";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { isReadablePost, isVisibleCategory, postsUseCases } from "@/modules/posts";
import { getSession } from "@/lib/auth";
import { privateNoStore } from "@/lib/server/private-no-store";
import { toPostByIdResponse } from "@/lib/frontend/post";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { recordPostChanges } from "@/lib/server/post-audit";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { POST_PUBLIC_CODE, VERSION_CONFLICT_CODE } from "@/lib/errors";

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: Context) {
  const { id } = await context.params;
  const post = await postsQueries.getPostById(id);
  if (!post) return jsonOk(null, { status: 404 });

  const denied = await requirePermission("posts:write");
  // 未公開（含未到發布時間）的文章需具備後台讀取權限；失敗一律回 404（而非
  // requirePermission 的 401/403），避免揭露「此 ID 存在但你看不到」。
  if (denied && !isReadablePost(post, { allowDraft: false })) return jsonOk(null, { status: 404 });
  // 案例頁關閉時訪客也讀不到案例
  if (denied && post.type === "CASE" && (await siteSettingsQueries.getDefault())?.showCases === false) {
    return jsonOk(null, { status: 404 });
  }

  // 案例的內部資料只給具 posts:write 的後台；其他人只拿得到過濾後的 caseInfo
  const { caseData, ...publicPost } = post;
  // 隱藏分類不給訪客；後台需要完整分類，儲存時才不會掉
  if (denied) {
    return jsonOk({ ...toPostByIdResponse({ ...publicPost, categories: post.categories.filter(isVisibleCategory) }), caseInfo: publicPost.caseInfo });
  }
  return privateNoStore(jsonOk({ ...toPostByIdResponse(publicPost), caseData }));
}

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.update_failed", async () => {
    const session = await getSession();
    const { id } = await context.params;
    const raw = await readJsonObject(request);
    const parsed = postApiSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }

    const result = await postsUseCases.updatePostWithVersion(id, parsePostApiInput(parsed.data), session?.user?.id ?? null);
    if (!result.ok) {
      if (result.reason === "public") {
        // 公開時可能由系統填入時間，編輯頁接續編輯時才不會把它清空
        const headers = result.publishedAt ? { "X-Published-At": result.publishedAt.toISOString() } : undefined;
        return jsonError("這篇內容目前公開中，修改須先存成未發布的變更。請重新載入後再編輯", 409, headers, POST_PUBLIC_CODE);
      }
      if (result.reason === "conflict") {
        return jsonError("文章已被其他人更新，請重新整理後再試", 409, undefined, VERSION_CONFLICT_CODE);
      }
      return jsonError("文章不存在", 404);
    }
    if (result.affectsPublic) revalidatePublicContent("post.updated");
    await recordPostChanges(result.id, result.changes);
    const { updatedAt, publishedAt, isPublic } = result;
    return jsonOk({ id: result.id, updatedAt, publishedAt, isPublic });
  });
}

const featuredSchema = z.object({ featured: z.boolean() });

export async function PATCH(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.patch_failed", async () => {
    const { id } = await context.params;
    const raw = await readJsonObject(request);

    if (raw.restore === true) {
      await postsUseCases.restorePost(id);
      revalidatePublicContent("post.restored");
      await recordAuditEventSafely({ action: "post.restored", resourceType: "post", resourceId: id, summary: {} });
      return jsonOk({ ok: true, restored: true });
    }

    const parsed = featuredSchema.safeParse(raw);
    if (!parsed.success) return jsonError("不支援的更新操作");

    const result = await postsUseCases.setPostFeatured(id, parsed.data.featured);
    if (!result) return jsonError("文章不存在", 404);
    if (result.affectsPublic) revalidatePublicContent("post.featured");
    return jsonOk({ ok: true, featured: parsed.data.featured });
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.delete_failed", async () => {
    const { id } = await context.params;
    await postsUseCases.removePost(id);
    revalidatePublicContent("post.deleted");
    await recordAuditEventSafely({ action: "post.deleted", resourceType: "post", resourceId: id, summary: {} });
    return jsonOk({ ok: true });
  });
}
