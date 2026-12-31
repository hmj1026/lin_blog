import { jsonOk } from "@/lib/api-utils";
import { badRequest } from "@/lib/errors";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute } from "@/lib/server/guarded-route";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import type { AuditAction } from "@/modules/audit";
import { industriesUseCases } from "@/modules/posts";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const PERMISSION = ["settings:manage"];

/** 公開快取失效後寫稽核。 */
async function changed(action: AuditAction, id: string) {
  revalidatePublicContent(action);
  await recordAuditEventSafely({ action, resourceType: "industry", resourceId: id });
}

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, PERMISSION, "admin.industries.update_failed", async () => {
    const { id } = await context.params;
    const updated = await industriesUseCases.update(id, await readJsonObject(request), await revisionContext());
    await changed("industry.updated", id);
    return jsonOk(updated);
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, PERMISSION, "admin.industries.delete_failed", async () => {
    const { id } = await context.params;
    await industriesUseCases.remove(id);
    await changed("industry.deleted", id);
    return jsonOk({ id });
  });
}

/** `{ restore: true }` 還原已刪除的產業。 */
export async function PATCH(request: Request, context: Context) {
  return guardedRoute(request, PERMISSION, "admin.industries.restore_failed", async () => {
    const { id } = await context.params;
    if ((await readJsonObject(request)).restore !== true) throw badRequest("不支援的操作");
    await industriesUseCases.restore(id);
    await changed("industry.restored", id);
    return jsonOk({ id });
  });
}
