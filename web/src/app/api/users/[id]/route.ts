import { handleApiError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { securityAdminUseCases } from "@/modules/security-admin";
import { toUserAdminRowDto } from "@/modules/security-admin/presentation/dto";
import { getSession } from "@/lib/auth";
import { revisionContext } from "@/lib/server/revision-context";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

// 公開快取不受影響：公開作者名稱來自站點設定，不是使用者資料

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "users:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const previous = await securityAdminUseCases.getUserAuthSnapshot(id);
    const user = await securityAdminUseCases.updateUser(id, payload, await revisionContext());
    // 與更新前快照實際比對，避免稽核永遠宣稱三個欄位皆變更；密碼重設只記錄事實、不記錄值。
    const changedFields = [
      ...("email" in payload && (!previous || user.email !== previous.email) ? ["email"] : []),
      ...("name" in payload && (!previous || (user.name ?? null) !== (previous.name ?? null)) ? ["name"] : []),
      ...("roleId" in payload && (!previous || user.roleId !== previous.roleId) ? ["roleId"] : []),
      ...(typeof payload.password === "string" && payload.password.length > 0 ? ["password"] : []),
    ];
    await recordAuditEventSafely({
      action: "user.updated",
      resourceType: "user",
      resourceId: id,
      summary: {
        changedFields,
        fromRoleId: previous?.roleId,
        toRoleId: user.roleId,
      },
    });
    return jsonOk(toUserAdminRowDto(user));
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  const authError = await requireAdminMutation(request, "users:manage");
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const session = await getSession();
    const user = await securityAdminUseCases.softDeleteUser(id, { actorId: session?.user?.id });
    await recordAuditEventSafely({ action: "user.disabled", resourceType: "user", resourceId: id, summary: { fromStatus: "active", toStatus: "disabled" } });
    return jsonOk(toUserAdminRowDto(user));
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

/** 復原已停用的使用者。 */
export async function PATCH(request: Request, context: Context) {
  const denied = await requireAdminMutation(request, "users:manage");
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const user = await securityAdminUseCases.restoreUser(id);
    await recordAuditEventSafely({ action: "user.restored", resourceType: "user", resourceId: id, summary: { fromStatus: "disabled", toStatus: "active", toRoleId: user.roleId } });
    return jsonOk(toUserAdminRowDto(user));
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
