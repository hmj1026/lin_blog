import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { securityAdminUseCases } from "@/modules/security-admin";
import { toUserAdminRowDto } from "@/modules/security-admin/presentation/dto";
import { getSession } from "@/lib/auth";
import { revisionContext } from "@/lib/server/revision-context";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：公開作者名稱來自站點設定，不是使用者資料

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, "users:manage", "admin.users.update_failed", async () => {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const { user, summary } = await securityAdminUseCases.updateUserWithAudit(id, payload, await revisionContext());
    await recordAuditEventSafely({ action: "user.updated", resourceType: "user", resourceId: id, summary });
    return jsonOk(toUserAdminRowDto(user));
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, "users:manage", "admin.users.delete_failed", async () => {
    const { id } = await context.params;
    const session = await getSession();
    const user = await securityAdminUseCases.softDeleteUser(id, { actorId: session?.user?.id });
    await recordAuditEventSafely({ action: "user.disabled", resourceType: "user", resourceId: id, summary: { fromStatus: "active", toStatus: "disabled" } });
    return jsonOk(toUserAdminRowDto(user));
  });
}

/** 復原已停用的使用者。 */
export async function PATCH(request: Request, context: Context) {
  return guardedRoute(request, "users:manage", "admin.users.patch_failed", async () => {
    const { id } = await context.params;
    const user = await securityAdminUseCases.restoreUser(id);
    await recordAuditEventSafely({ action: "user.restored", resourceType: "user", resourceId: id, summary: { fromStatus: "disabled", toStatus: "active", toRoleId: user.roleId } });
    return jsonOk(toUserAdminRowDto(user));
  });
}
