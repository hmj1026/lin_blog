import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { securityAdminUseCases } from "@/modules/security-admin";
import { securityAdminQueries } from "@/lib/server-queries";
import { toPermissionDto, toRoleDto } from "@/modules/security-admin/presentation/dto";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：角色不顯示在公開頁

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return guardedRoute(request, "roles:manage", "admin.roles.list_failed", async () => {
    const { roles, permissions } = await securityAdminQueries.listRolesAndPermissions();

    return jsonOk({
      permissions: permissions.map(toPermissionDto),
      roles: roles.map(toRoleDto),
    });
  });
}

export async function POST(request: Request) {
  return guardedRoute(request, "roles:manage", "admin.roles.create_failed", async () => {
    const role = await securityAdminUseCases.createRole(await readJsonObject(request));
    await recordAuditEventSafely({ action: "role.created", resourceType: "role", resourceId: role.id, summary: { affectedCount: role.permissionKeys?.length ?? 0 } });
    return jsonOk(toRoleDto(role));
  });
}
