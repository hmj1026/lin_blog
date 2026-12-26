import { handleApiError, jsonError, jsonOk, requireAnyPermission, requirePermission } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { privateNoStore } from "@/lib/server/private-no-store";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { revisionContext } from "@/lib/server/revision-context";
import { isRevisionResource, revisionsUseCases } from "@/modules/revisions";

type Context = { params: Promise<{ resource: string; resourceId: string; revisionId: string }> };

export const dynamic = "force-dynamic";

async function readTarget(context: Context) {
  const { resource, resourceId, revisionId } = await context.params;
  if (!isRevisionResource(resource) || !/^[1-9]\d{0,8}$/.test(revisionId)) return null;
  return { resource, resourceId, revisionId: Number(revisionId), policy: revisionsUseCases.getResourcePolicy(resource) };
}

/** 比較這筆紀錄與目前內容。 */
export async function GET(_request: Request, context: Context) {
  const target = await readTarget(context);
  if (!target) return jsonError("變更紀錄不存在", 404);
  const denied = await requireAnyPermission([target.policy.permission].flat());
  if (denied) return privateNoStore(denied);

  try {
    const canReadUnpublishedPosts = target.resource === "homepage" && await requirePermission("posts:write") === null;
    const detail = await revisionsUseCases.describeRevision(target.resource, target.resourceId, target.revisionId, { canReadUnpublishedPosts });
    return privateNoStore(jsonOk(detail));
  } catch (error) {
    return privateNoStore(handleApiError(error));
  }
}

/** 還原成這筆紀錄的內容。 */
export async function POST(request: Request, context: Context) {
  const target = await readTarget(context);
  if (!target) return jsonError("變更紀錄不存在", 404);
  const denied = await requireAdminMutation(request, target.policy.permission);
  if (denied) return denied;

  try {
    const body = await request.json().catch(() => null) as { replaceDraft?: unknown; draftRevision?: unknown } | null;
    let newsletterDenied: Response | null = null;
    const restored = await revisionsUseCases.restoreRevision(target.resource, target.resourceId, target.revisionId, await revisionContext("RESTORE"), {
      canConfigureNewsletter: async () => {
        newsletterDenied = await requirePermission("subscribers:configure");
        return newsletterDenied === null;
      },
      replaceDraft: body?.replaceDraft === true,
      draftRevision: Number.isInteger(body?.draftRevision) ? body!.draftRevision as number : 0,
    });
    if ("missingPermission" in restored) return newsletterDenied ?? jsonError("禁止存取", 403);
    if (target.policy.affectsPublic) revalidatePublicContent("revision.restored");
    await recordAuditEventSafely({
      action: "revision.restored", resourceType: target.policy.audit, resourceId: target.resourceId,
      summary: { changedFields: restored.fields, scope: target.resource, referenceIds: [String(target.revisionId)], ...restored.audit },
    });
    return jsonOk({ restored: true });
  } catch (error) {
    return handleApiError(error);
  }
}
