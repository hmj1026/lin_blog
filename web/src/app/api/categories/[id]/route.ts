import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { categorySchema } from "@/lib/validations/category.schema";
import { postsUseCases } from "@/modules/posts";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { handleTaxonomyPatch } from "@/lib/server/taxonomy-patch";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { findHomepageReferences } from "@/lib/server/storefront";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  return guardedRoute(request, "categories:manage", "admin.categories.detail_failed", async () => {
    const { id } = await context.params;
    const [impact, homepageReferences] = await Promise.all([
      postsUseCases.getCategoryDeletionImpact(id),
      findHomepageReferences(id),
    ]);
    return jsonOk({ ...impact, homepageReferences });
  });
}

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "categories:manage", "admin.categories.update_failed", async () => {
    const { id } = await context.params;
    const raw = await readJsonObject(request);
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const updated = await postsUseCases.updateCategory(id, parsed.data, await revisionContext());
    revalidatePublicContent("category.updated");
    return jsonOk(updated);
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "categories:manage", "admin.categories.delete_failed", async () => {
    const { id } = await context.params;
    const removed = await postsUseCases.removeCategory(id);
    revalidatePublicContent("category.deleted");
    await recordAuditEventSafely({ action: "category.deleted", resourceType: "category", resourceId: id, summary: {} });
    return jsonOk(removed);
  });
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
