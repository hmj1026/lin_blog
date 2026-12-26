import bcrypt from "bcryptjs";
import { adminUserCreateSchema, adminUserUpdateSchema } from "@/lib/validations/admin-user.schema";
import { roleUpsertSchema } from "@/lib/validations/role.schema";
import type { RevisionContext } from "@/modules/revisions";
import type { SecurityAdminRepository } from "./ports";
import {
  roleHasPermission as roleHasPermissionRule,
  roleHasAnyPermission as roleHasAnyPermissionRule,
} from "../domain/rules";
import { permissionDependencyViolations } from "../domain/permission-dependencies";
import { ADMIN_ACCESS_PERMISSION } from "../domain/permissions";
import { ApiException, badRequest, conflict, notFoundError } from "@/lib/errors";

/**
 * 伺服器端強制驗證權限相依性；集合缺少相依權限時擲出 400 錯誤，
 * 讓直接呼叫 API 也無法繞過前端的相依性阻擋。
 */
function assertPermissionDependencies(permissionKeys: string[]): void {
  const violations = permissionDependencyViolations(permissionKeys);
  if (violations.length > 0) {
    const detail = violations.map((v) => `${v.permissionKey} 需要先啟用 ${v.requires}`).join("；");
    throw badRequest(`權限相依性不完整：${detail}`);
  }
}

const ROLE_DELETED = "使用者所屬的角色已刪除，請先復原角色";

/** 讓版本還原可辨識角色代稱衝突，沿用還原時的提示。 */
export class DuplicateRoleKey extends ApiException {
  constructor(deletedName?: string) {
    super(deletedName === undefined
      ? "角色代稱已被使用"
      : `角色代稱已被已刪除的角色「${deletedName}」使用，請在「已刪除的角色」復原後改掉它的代稱，或改用其他代稱`, 409);
  }
}

export type SecurityAdminUseCases = ReturnType<typeof createSecurityAdminUseCases>;

/**
 * 建立資安管理模組的 Use Cases
 * 包含角色權限管理與後台使用者管理
 * 
 * @param deps - 依賴的 Repositories
 */
export function createSecurityAdminUseCases(deps: { repo: SecurityAdminRepository }) {
  async function updateRole(id: string, payload: unknown, revision: RevisionContext = { actorId: null }) {
    const data = roleUpsertSchema.parse(payload);
    assertPermissionDependencies(data.permissionKeys);
    const current = await deps.repo.getRoleAccessState(id);
    if (current?.deletedAt) throw conflict("角色已刪除，請先復原角色");
    const removesAdminAccess =
      roleHasPermissionRule(current, ADMIN_ACCESS_PERMISSION) &&
      !data.permissionKeys.includes(ADMIN_ACCESS_PERMISSION);
    if (removesAdminAccess) {
      const [roleUserCount, administratorCount] = await Promise.all([
        deps.repo.countActiveUsersForRole(id),
        deps.repo.countActiveUsersWithPermission(ADMIN_ACCESS_PERMISSION),
      ]);
      if (administratorCount <= roleUserCount) {
        throw conflict("至少需要保留一位啟用中的管理者");
      }
    }
    // 前置檢查給出友善的即時錯誤；enforceAdminFloor 讓 repo 於交易內原子重驗，
    // 關閉兩個請求同時通過前置檢查、最終移除所有管理者的競態窗口。
    return deps.repo.updateRole({ id, key: data.key, name: data.name, permissionKeys: data.permissionKeys, enforceAdminFloor: removesAdminAccess, revision });
  }

  async function updateUser(id: string, payload: unknown, revision: RevisionContext = { actorId: null }) {
    const data = adminUserUpdateSchema.parse(payload);
    const [currentlyAdmin, targetRole] = await Promise.all([
      deps.repo.userHasPermission(id, ADMIN_ACCESS_PERMISSION),
      deps.repo.getRoleAccessState(data.roleId),
    ]);
    if (targetRole?.deletedAt) throw conflict(ROLE_DELETED);
    const removesAdminAccess = currentlyAdmin && !roleHasPermissionRule(targetRole, ADMIN_ACCESS_PERMISSION);
    if (removesAdminAccess) {
      const administratorCount = await deps.repo.countActiveUsersWithPermission(ADMIN_ACCESS_PERMISSION);
      if (administratorCount <= 1) {
        throw conflict("至少需要保留一位啟用中的管理者");
      }
    }
    const passwordHash = data.password ? await bcrypt.hash(data.password, 10) : undefined;
    // enforceAdminFloor 讓 repo 於交易內原子重驗，避免並行降權移除最後一位管理者。
    return deps.repo.updateUser({ id, email: data.email, name: data.name, roleId: data.roleId, passwordHash, enforceAdminFloor: removesAdminAccess, revision });
  }

  return {
    /**
     * 檢查角色是否擁有特定權限
     */
    roleHasPermission: async (roleId: string, permissionKey: string) =>
      roleHasPermissionRule(await deps.repo.getRoleAccessState(roleId), permissionKey),
    /**
     * 檢查角色是否擁有任一權限
     */
    roleHasAnyPermission: async (roleId: string, permissionKeys: string[]) =>
      roleHasAnyPermissionRule(await deps.repo.getRoleAccessState(roleId), permissionKeys),
    /** 列出角色的所有權限 key */
    listRolePermissions: (roleId: string) => deps.repo.listRolePermissionKeys(roleId),

    /**
     * 取得所有角色與權限列表 (用於權限管理介面)
     */
    listRolesAndPermissions: async () => {
      const [roles, permissions] = await Promise.all([deps.repo.listRolesWithPermissions(), deps.repo.listPermissions()]);
      return { roles, permissions };
    },

    /**
     * 建立新角色
     */
    createRole: (payload: unknown) => {
      const data = roleUpsertSchema.parse(payload);
      assertPermissionDependencies(data.permissionKeys);
      return deps.repo.createRole({ key: data.key, name: data.name, permissionKeys: data.permissionKeys });
    },

    /**
     * 更新角色
     */
    updateRole,
    async updateRoleWithAudit(id: string, payload: unknown, revision: RevisionContext) {
      const before = await deps.repo.getRoleAuditState(id);
      const role = await updateRole(id, payload, revision);
      // 權限只比較集合，忽略順序與重複的鍵。
      const previous = new Set(before?.permissionKeys);
      const next = new Set(role.permissionKeys);
      const changedFields = [];
      if (role.key !== before?.key) changedFields.push("key");
      if (role.name !== before?.name) changedFields.push("name");
      if (next.size !== previous.size || [...next].some(key => !previous.has(key))) changedFields.push("permissions");
      return { role, summary: { changedFields, affectedCount: next.size } };
    },

    /** 軟刪除角色 */
    softDeleteRole: async (id: string) => {
      const assignedUserCount = await deps.repo.countActiveUsersForRole(id);
      if (assignedUserCount > 0) {
        throw conflict(`此角色仍有 ${assignedUserCount} 位啟用中的使用者，請先重新指派`);
      }
      return deps.repo.softDeleteRole(id);
    },
    /** 復原已刪除的角色，權限與刪除前相同。 */
    restoreRole: async (id: string) => {
      const restored = await deps.repo.restoreRole(id);
      if (!restored) throw notFoundError("找不到已刪除的角色");
      return restored;
    },
    listDeletedRoles: () => deps.repo.listDeletedRoles(),
    /** 取得所有活躍角色（未刪除） */
    listActiveRoles: () => deps.repo.listActiveRoles(),

    /**
     * 取得後台使用者列表
     */
    listUsers: (params?: { includeDeleted?: boolean }) => deps.repo.listUsersWithRoles({ includeDeleted: params?.includeDeleted ?? false }),

    /**
     * 建立後台使用者
     */
    createUser: async (payload: unknown) => {
      const data = adminUserCreateSchema.parse(payload);
      const passwordHash = await bcrypt.hash(data.password, 10);
      return deps.repo.createUser({ email: data.email, passwordHash, name: data.name, roleId: data.roleId });
    },

    /**
     * 更新後台使用者
     */
    updateUser,
    async updateUserWithAudit(id: string, payload: Record<string, unknown>, revision: RevisionContext) {
      const before = await deps.repo.getUserAuthSnapshot(id);
      const user = await updateUser(id, payload, revision);
      const changedFields = [];
      if ("email" in payload && user.email !== before?.email) changedFields.push("email");
      if ("name" in payload && (!before || user.name !== before.name)) changedFields.push("name");
      if ("roleId" in payload && user.roleId !== before?.roleId) changedFields.push("roleId");
      // 密碼只記錄重設事實，不記錄值。
      if (typeof payload.password === "string" && payload.password.length > 0) changedFields.push("password");
      return { user, summary: { changedFields, fromRoleId: before?.roleId, toRoleId: user.roleId } };
    },

    /** 軟刪除使用者 */
    softDeleteUser: async (id: string, context?: { actorId?: string }) => {
      if (context?.actorId === id) {
        throw conflict("無法停用目前登入的帳號");
      }
      const isAdmin = await deps.repo.userHasPermission(id, ADMIN_ACCESS_PERMISSION);
      if (isAdmin) {
        const administratorCount = await deps.repo.countActiveUsersWithPermission(ADMIN_ACCESS_PERMISSION);
        if (administratorCount <= 1) {
          throw conflict("至少需要保留一位啟用中的管理者");
        }
      }
      // enforceAdminFloor 讓 repo 於交易內原子重驗，避免並行停用移除最後一位管理者。
      return deps.repo.softDeleteUser(id, { enforceAdminFloor: isAdmin });
    },
    /** 復原已停用的使用者，密碼與角色不變。 */
    restoreUser: async (id: string) => {
      const restored = await deps.repo.restoreUser(id);
      if (restored.ok) return restored.user;
      throw restored.reason === "role-deleted" ? conflict(ROLE_DELETED) : notFoundError("找不到已停用的使用者");
    },
    /** 計算活躍使用者總數 */
    countActiveUsers: () => deps.repo.countActiveUsers(),

    /** 取得全域權限版本號 */
    getPermissionsVersion: () => deps.repo.getPermissionsVersion(),
    /** 取得使用者當前的授權快照（角色與權限） */
    getUserAuthSnapshot: (userId: string) => deps.repo.getUserAuthSnapshot(userId),
  };
}
