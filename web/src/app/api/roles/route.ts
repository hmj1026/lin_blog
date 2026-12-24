import { handleApiError, jsonOk, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { securityAdminUseCases } from "@/modules/security-admin";
import { securityAdminQueries } from "@/lib/server-queries";
import { toPermissionDto, toRoleDto } from "@/modules/security-admin/presentation/dto";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：角色不顯示在公開頁

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requirePermission("roles:manage");
  if (authError) return authError;

  const { roles, permissions } = await securityAdminQueries.listRolesAndPermissions();

  return jsonOk({
    permissions: permissions.map(toPermissionDto),
    roles: roles.map(toRoleDto),
  });
}

export async function POST(request: Request) {
  const authError = await requireAdminMutation(request, "roles:manage");
  if (authError) return authError;

  try {
    const role = await securityAdminUseCases.createRole(await readJsonObject(request));
    await recordAuditEventSafely({ action: "role.created", resourceType: "role", resourceId: role.id, summary: { affectedCount: role.permissionKeys?.length ?? 0 } });
    return jsonOk(toRoleDto(role));
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
