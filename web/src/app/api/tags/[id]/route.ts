import { handleApiError, jsonOk, jsonError } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { readJsonObject } from "@/lib/server/read-json";
import { tagSchema } from "@/lib/validations/tag.schema";
import { postsUseCases } from "@/modules/posts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { handleTaxonomyPatch } from "@/lib/server/taxonomy-patch";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { toNotFound, toSlugConflict } from "@/lib/server/write-errors";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "tags:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const raw = await readJsonObject(request);
    const parsed = tagSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const updated = await postsUseCases.updateTag(id, parsed.data, await revisionContext()).catch(async (error) => {
      throw await toSlugConflict(error, "標籤", parsed.data.slug, postsUseCases.listAllTags);
    });
    revalidatePublicContent("tag.updated");
    return jsonOk(updated);
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "tags:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const removed = await postsUseCases.removeTag(id).catch((error) => {
      throw toNotFound(error, "標籤不存在");
    });
    revalidatePublicContent("tag.deleted");
    await recordAuditEventSafely({ action: "tag.deleted", resourceType: "tag", resourceId: id, summary: {} });
    return jsonOk(removed);
  } catch (error: unknown) {
    return handleApiError(error);
  }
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
