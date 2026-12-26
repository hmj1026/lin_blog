import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { securityAdminUseCases } from "@/modules/security-admin";
import { toRoleDto } from "@/modules/security-admin/presentation/dto";
import { revisionContext } from "@/lib/server/revision-context";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：角色不顯示在公開頁

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "roles:manage", "admin.roles.update_failed", async () => {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const { role, summary } = await securityAdminUseCases.updateRoleWithAudit(id, payload, await revisionContext());
    await recordAuditEventSafely({ action: "role.updated", resourceType: "role", resourceId: id, summary });
    return jsonOk(toRoleDto(role));
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "roles:manage", "admin.roles.delete_failed", async () => {
    const { id } = await context.params;
    const role = await securityAdminUseCases.softDeleteRole(id);
    await recordAuditEventSafely({ action: "role.deleted", resourceType: "role", resourceId: id, summary: {} });
    return jsonOk({ id: role.id, ok: true });
  });
}

/** 復原已刪除的角色。 */
export async function PATCH(request: Request, context: Context) {
  return guardedRoute(request, "roles:manage", "admin.roles.patch_failed", async () => {
    const { id } = await context.params;
    const role = await securityAdminUseCases.restoreRole(id);
    await recordAuditEventSafely({ action: "role.restored", resourceType: "role", resourceId: id, summary: {} });
    return jsonOk(role);
  });
}
