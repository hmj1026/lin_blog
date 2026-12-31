import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { postDraftUseCases } from "@/modules/posts";

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

// 公開快取不受影響：這裡只寫入未發布的變更，公開內容僅由 publish 寫入

/** 儲存公開中內容的未發布變更；修訂號不符時拒絕。回應只帶狀態，不回傳內容。 */
export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.draft.update_failed", async () => {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    const { revision, editorName, updatedAt } = await postDraftUseCases.save(id, payload, actorId);
    return jsonOk({ revision, editorName, updatedAt });
  });
}

/** 捨棄未發布的變更，無法復原。 */
export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.draft.delete_failed", async () => {
    const { id } = await context.params;
    await postDraftUseCases.discard(id, await readJsonObject(request));
    return jsonOk(null);
  });
}
