import { handleApiError, jsonOk, jsonError, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { categorySchema } from "@/lib/validations/category.schema";
import { postsUseCases } from "@/modules/posts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { handleTaxonomyPatch } from "@/lib/server/taxonomy-patch";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { findHomepageReferences } from "@/lib/server/category-usage";
import { toNotFound, toSlugConflict } from "@/lib/server/write-errors";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const authError = await requirePermission("categories:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const [impact, homepageReferences] = await Promise.all([
      postsUseCases.getCategoryDeletionImpact(id),
      findHomepageReferences(id),
    ]);
    return jsonOk({ ...impact, homepageReferences });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "categories:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const raw = await readJsonObject(request);
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const updated = await postsUseCases.updateCategory(id, parsed.data, await revisionContext()).catch(async (error) => {
      throw await toSlugConflict(error, "分類", parsed.data.slug, postsUseCases.listAllCategories);
    });
    revalidatePublicContent("category.updated");
    return jsonOk(updated);
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "categories:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const removed = await postsUseCases.removeCategory(id).catch((error) => {
      throw toNotFound(error, "分類不存在");
    });
    revalidatePublicContent("category.deleted");
    await recordAuditEventSafely({ action: "category.deleted", resourceType: "category", resourceId: id, summary: {} });
    return jsonOk(removed);
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  return handleTaxonomyPatch(request, context, {
    permission: "categories:manage",
    resourceType: "category",
    merge: async (id, targetId) => postsUseCases.mergeCategory(id, targetId, (await revisionContext()).actorId),
    undoMerge: (id) => postsUseCases.undoCategoryMerge(id),
    restore: (id) => postsUseCases.restoreCategory(id),
  });
}
