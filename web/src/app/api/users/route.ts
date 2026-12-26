import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { securityAdminUseCases } from "@/modules/security-admin";
import { securityAdminQueries } from "@/lib/server-queries";
import { toUserAdminRowDto } from "@/modules/security-admin/presentation/dto";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：公開作者名稱來自站點設定，不是使用者資料

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return guardedRoute(request, "users:manage", "admin.users.list_failed", async () => {
    const users = await securityAdminQueries.listUsers({ includeDeleted: false });
    return jsonOk(users.map(toUserAdminRowDto));
  });
}

export async function POST(request: Request) {
  return guardedRoute(request, "users:manage", "admin.users.create_failed", async () => {
    const user = await securityAdminUseCases.createUser(await readJsonObject(request));
    await recordAuditEventSafely({
      action: "user.created",
      resourceType: "user",
      resourceId: user.id,
      summary: { changedFields: ["email", "name", "roleId"] },
    });
    return jsonOk(toUserAdminRowDto(user), { status: 201 });
  });
}
