import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { toolDraftUseCases } from "@/modules/tools";
import { toolErrors } from "../../errors";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.draft.detail_failed", async () => {
    const draft = await toolDraftUseCases.get((await context.params).id);
    return jsonOk(draft && { revision: draft.revision, editorName: draft.editorName, updatedAt: draft.updatedAt });
  }, toolErrors);
}

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.draft.update_failed", async () => {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    // 公開快取不受影響：只儲存草稿（也不記活動），公開資料僅由上架與發布寫入
    const { revision, baseRevision, editorName, updatedAt } = await toolDraftUseCases.save(id, payload, actorId);
    return jsonOk({ revision, baseRevision, editorName, updatedAt });
  }, toolErrors);
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.draft.delete_failed", async () => {
    await toolDraftUseCases.discard((await context.params).id, await readJsonObject(request));
    return jsonOk(null);
  }, toolErrors);
}
