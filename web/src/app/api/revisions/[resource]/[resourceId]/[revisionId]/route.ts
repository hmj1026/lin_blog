import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { privateNoStore } from "@/lib/server/private-no-store";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { revisionContext } from "@/lib/server/revision-context";
import { isRevisionResource, revisionsUseCases, type RevisionResource } from "@/modules/revisions";

type Context = { params: Promise<{ resource: string; resourceId: string; revisionId: string }> };

export const dynamic = "force-dynamic";

/** 內容會指定文章或案例的項目；比較時須決定能否顯示未公開的標題。 */
const REFERENCES_POSTS = new Set<RevisionResource>(["homepage", "services"]);

async function readTarget(context: Context) {
  const { resource, resourceId, revisionId } = await context.params;
  if (!isRevisionResource(resource) || !/^[1-9]\d{0,8}$/.test(revisionId)) return null;
  return { resource, resourceId, revisionId: Number(revisionId), policy: revisionsUseCases.getResourcePolicy(resource) };
}

/** 比較這筆紀錄與目前內容。 */
export async function GET(request: Request, context: Context) {
  const target = await readTarget(context);
  if (!target) return privateNoStore(jsonError("變更紀錄不存在", 404));
  return guardedRoute(request, { any: [target.policy.permission].flat() }, "admin.revisions.detail_failed", async () => {
    const canReadUnpublishedPosts = REFERENCES_POSTS.has(target.resource) && await requirePermission("posts:write") === null;
    const detail = await revisionsUseCases.describeRevision(target.resource, target.resourceId, target.revisionId, { canReadUnpublishedPosts });
    return jsonOk(detail);
  });
}

/** 還原成這筆紀錄的內容。 */
export async function POST(request: Request, context: Context) {
  const target = await readTarget(context);
  if (!target) return privateNoStore(jsonError("變更紀錄不存在", 404));
  const { permission } = target.policy;
  return guardedRoute(request, Array.isArray(permission) ? { any: permission } : permission, "admin.revisions.restore_failed", async () => {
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
      // 帳號與角色變更屬高風險，用不同動作區分
      action: target.resource === "user" ? "user.reverted" : target.resource === "role" ? "role.reverted" : "revision.restored",
      resourceType: target.policy.audit, resourceId: target.resourceId,
      summary: { changedFields: restored.fields, scope: target.resource, referenceIds: [String(target.revisionId)], ...restored.audit },
    });
    return jsonOk({ restored: true });
  });
}
