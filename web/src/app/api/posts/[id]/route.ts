import { handleApiError, jsonOk, jsonError, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { postApiSchema, parsePostApiInput } from "@/lib/validations/post.schema";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { isReadablePost, isVisibleCategory, postsUseCases } from "@/modules/posts";
import { getSession } from "@/lib/auth";
import { privateNoStore } from "@/lib/server/private-no-store";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { toPostByIdResponse } from "@/lib/frontend/post";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { VERSION_CONFLICT_CODE } from "@/lib/errors";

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
  const authError = await requireAdminMutation(request, "posts:write");
  if (authError) return authError;

  try {
    const session = await getSession();
    const { id } = await context.params;
    const raw = await readJsonObject(request);
    const parsed = postApiSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }

    const result = await postsUseCases.updatePostWithVersion(id, parsePostApiInput(parsed.data), session?.user?.id ?? null);
    if (!result.ok) {
      if (result.reason === "conflict") {
        return jsonError("文章已被其他人更新，請重新整理後再試", 409, undefined, VERSION_CONFLICT_CODE);
      }
      return jsonError("文章不存在", 404);
    }
    if (result.affectsPublic) revalidatePublicContent("post.updated");
    return jsonOk({ id: result.id, updatedAt: result.updatedAt.toISOString() });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "posts:write");
  if (authError) return authError;

  try {
      const { id } = await context.params;
      const raw = await readJsonObject(request);
    
    // 支援局部更新（如切換 featured）
    if (raw.restore === true) {
      await postsUseCases.restorePost(id);
      revalidatePublicContent("post.restored");
      await recordAuditEventSafely({ action: "post.restored", resourceType: "post", resourceId: id, summary: {} });
      return jsonOk({ ok: true, restored: true });
    }

    if ("featured" in raw && typeof raw.featured === "boolean") {
      const post = await postsQueries.getPostById(id);
      if (!post) return jsonError("文章不存在", 404);
      
      await postsUseCases.updatePost(id, {
        ...post,
        featured: raw.featured,
        categoryIds: post.categories.map((c) => c.id),
        tagIds: post.tags.map((t) => t.id),
      });
      if (post.status !== "DRAFT") revalidatePublicContent("post.featured");
      return jsonOk({ ok: true, featured: raw.featured });
    }
    
    return jsonError("不支援的更新操作");
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "posts:write");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    await postsUseCases.removePost(id);
    revalidatePublicContent("post.deleted");
    await recordAuditEventSafely({ action: "post.deleted", resourceType: "post", resourceId: id, summary: {} });
    return jsonOk({ ok: true });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
