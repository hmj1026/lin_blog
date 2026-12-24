import { jsonOk, handleApiError, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { securityAdminUseCases } from "@/modules/security-admin";
import { securityAdminQueries } from "@/lib/server-queries";
import { toUserAdminRowDto } from "@/modules/security-admin/presentation/dto";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：公開作者名稱來自站點設定，不是使用者資料

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await requirePermission("users:manage");
  if (authError) return authError;

  const users = await securityAdminQueries.listUsers({ includeDeleted: false });
  return jsonOk(users.map(toUserAdminRowDto));
}

export async function POST(request: Request) {
  const authError = await requireAdminMutation(request, "users:manage");
  if (authError) return authError;

  try {
    const user = await securityAdminUseCases.createUser(await readJsonObject(request));
    await recordAuditEventSafely({
      action: "user.created",
      resourceType: "user",
      resourceId: user.id,
      summary: { changedFields: ["email", "name", "roleId"] },
    });
    return jsonOk(toUserAdminRowDto(user), { status: 201 });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
