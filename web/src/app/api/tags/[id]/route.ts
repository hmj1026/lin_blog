import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { tagSchema } from "@/lib/validations/tag.schema";
import { postsUseCases } from "@/modules/posts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { handleTaxonomyPatch } from "@/lib/server/taxonomy-patch";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "tags:manage", "admin.tags.update_failed", async () => {
    const { id } = await context.params;
    const raw = await readJsonObject(request);
    const parsed = tagSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const updated = await postsUseCases.updateTag(id, parsed.data, await revisionContext());
    revalidatePublicContent("tag.updated");
    return jsonOk(updated);
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "tags:manage", "admin.tags.delete_failed", async () => {
    const { id } = await context.params;
    const removed = await postsUseCases.removeTag(id);
    revalidatePublicContent("tag.deleted");
    await recordAuditEventSafely({ action: "tag.deleted", resourceType: "tag", resourceId: id, summary: {} });
    return jsonOk(removed);
  });
}

export async function PATCH(request: Request, context: Context) {
  return handleTaxonomyPatch(request, context, {
    permission: "tags:manage",
    resourceType: "tag",
    merge: async (id, targetId) => postsUseCases.mergeTag(id, targetId, (await revisionContext()).actorId),
    undoMerge: (id) => postsUseCases.undoTagMerge(id),
    restore: (id) => postsUseCases.restoreTag(id),
  });
}
