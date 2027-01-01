import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { toolDraftUseCases, toolsUseCases } from "@/modules/tools";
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
    const draft = await toolDraftUseCases.get(id);
    if (!draft && payload.publicRevision === undefined) return jsonError("請提供公開版本");
    const { actorId } = await revisionContext();
    // 公開快取不受影響：未上架工具不可公開，已上架工具只儲存草稿。
    const saved = await toolDraftUseCases.save(id, payload, actorId);
    const tool = await toolsUseCases.getAdmin(id);
    if (tool && !tool.published) {
      await recordAuditEventSafely({
        action: "tool.updated",
        resourceType: "tool",
        resourceId: id,
        summary: { scope: tool.kind },
      });
    }
    return jsonOk({
      revision: saved.revision,
      baseRevision: saved.baseRevision,
      ...(!tool?.published ? { publicRevision: saved.baseRevision } : {}),
      editorName: saved.editorName,
      updatedAt: saved.updatedAt,
    });
  }, toolErrors);
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.tools.draft.delete_failed", async () => {
    await toolDraftUseCases.discard((await context.params).id, await readJsonObject(request));
    return jsonOk(null);
  }, toolErrors);
}
