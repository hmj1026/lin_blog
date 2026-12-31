import { guardedRoute } from "@/lib/server/guarded-route";
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";

/**
 * 批次更新文章狀態 API
 * POST /api/posts/batch
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return guardedRoute(request, "posts:write", "admin.posts.batch_failed", async () => {
    const body = await readJsonObject(request);
    const { action, postIds } = body as {
      action: "publish" | "draft" | "delete";
      postIds: string[];
    };

    if (!action || !postIds || !Array.isArray(postIds) || postIds.length === 0) {
      return jsonError("缺少 action 或 postIds");
    }

    // 逐一驗證每個 id 為非空字串，拒絕 [validId, null] 之類的異質陣列，避免無效 id 進入資料庫查詢。
    if (!postIds.every((postId) => typeof postId === "string" && postId.trim().length > 0)) {
      return jsonError("postIds 需為非空字串陣列");
    }

    // 上限對齊列表單頁最大筆數，避免單次請求觸發過量並發查詢。
    const MAX_BATCH_SIZE = 100;
    if (postIds.length > MAX_BATCH_SIZE) {
      return jsonError(`單次批次最多 ${MAX_BATCH_SIZE} 篇`);
    }

    let result;

    switch (action) {
      case "publish":
        result = await postsUseCases.batchPostAction({ action, postIds });
        break;

      case "draft": {
        // 下架後看不到未發布的變更，須先處理
        const pending = new Set(await postDraftUseCases.listPending(postIds));
        result = await postsUseCases.batchPostAction({ action, postIds: postIds.filter((id) => !pending.has(id)) });
        result.results.push(...[...pending].map((id) => (
          { id, ok: false, error: "blocked" as const, reason: "有未發布的變更，請先到編輯頁發布或捨棄，再設為草稿" }
        )));
        break;
      }

      case "delete":
        result = await postsUseCases.batchPostAction({ action, postIds });
        break;

      default:
        return jsonError("不支援的操作");
    }

    if (result.count > 0) revalidatePublicContent(`post.batch_${action}`);

    await recordAuditEventSafely({
      action: `posts.batch_${action}`,
      resourceType: "post",
      resourceId: "batch",
      summary: { affectedCount: result.count, referenceIds: result.results.filter(({ ok }) => ok).map(({ id }) => id) },
    });

    return jsonOk({
      message: `已${action === "publish" ? "發佈" : action === "draft" ? "設為草稿" : "刪除"} ${result.count} 篇文章`,
      count: result.count,
      results: result.results,
    });
  });
}
