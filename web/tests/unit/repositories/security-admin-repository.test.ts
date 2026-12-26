import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { uniqueConflict } from "../helpers/unique-conflict";

// Mock Prisma
vi.mock("@/lib/db", () => {
  const mockPrisma: any = {
    role: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    rolePermission: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    permission: {
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    permissionVersion: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  };
  mockPrisma.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(mockPrisma));
  return { prisma: mockPrisma };
});

// 變更紀錄由整合測試驗證；這裡只看被包住的寫入
vi.mock("@/modules/revisions/record", async (original) => ({
  ...(await original<typeof import("@/modules/revisions/record")>()),
  withRevision: (_tx: unknown, _target: unknown, _read: unknown, write: () => unknown) => write(),
  lockRevisions: vi.fn(),
  recordMerge: vi.fn(),
}));

// Import after mock
import { securityAdminRepositoryPrisma } from "@/modules/security-admin/infrastructure/prisma/security-admin.repository.prisma";

describe("securityAdminRepositoryPrisma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockRole = {
    id: "role-1",
    key: "admin",
    name: "Admin",
    deletedAt: null,
    perms: [{ id: "rp-1", permissionKey: "MANAGE_POSTS" }],
    _count: { users: 3 },
  };

  const mockUser = {
    id: "user-1",
    email: "test@example.com",
    name: "Test User",
    roleId: "role-1",
    role: mockRole,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe("getRoleAccessState", () => {
    it("returns raw deletedAt and permissionKeys without validity judgment", async () => {
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
        deletedAt: null,
        perms: [{ permissionKey: "MANAGE_POSTS" }],
      });
      const result = await securityAdminRepositoryPrisma.getRoleAccessState("role-1");
      expect(result).toEqual({ deletedAt: null, permissionKeys: ["MANAGE_POSTS"] });
    });

    it("returns raw state even for a soft-deleted role (no judgment in repo)", async () => {
      const when = new Date();
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
        deletedAt: when,
        perms: [{ permissionKey: "MANAGE_POSTS" }],
      });
      const result = await securityAdminRepositoryPrisma.getRoleAccessState("role-1");
      expect(result).toEqual({ deletedAt: when, permissionKeys: ["MANAGE_POSTS"] });
    });

    it("returns null if role not found", async () => {
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      expect(await securityAdminRepositoryPrisma.getRoleAccessState("role-1")).toBeNull();
    });
  });

  describe("listRolePermissionKeys", () => {
    it("returns list of permission keys", async () => {
      (prisma.rolePermission.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        { permissionKey: "A" },
        { permissionKey: "B" },
      ]);

      const result = await securityAdminRepositoryPrisma.listRolePermissionKeys("role-1");

      expect(result).toEqual(["A", "B"]);
    });
  });

  describe("createRole", () => {
    it("creates role with permissions", async () => {
      (prisma.role.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "role-1" });
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(mockRole);

      const result = await securityAdminRepositoryPrisma.createRole({
        key: "admin",
        name: "Admin",
        permissionKeys: ["MANAGE_POSTS"],
      });

      expect(result.id).toBe("role-1");
      expect(prisma.role.create).toHaveBeenCalled();
      expect(prisma.rolePermission.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [{ roleId: "role-1", permissionKey: "MANAGE_POSTS" }],
        })
      );
    });
  });

  describe("updateRole", () => {
    it("updates role and permissions", async () => {
      (prisma.role.update as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "role-1" });
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(mockRole);

      await securityAdminRepositoryPrisma.updateRole({
        revision: { actorId: null },
        id: "role-1",
        key: "admin",
        name: "Admin Updated",
        permissionKeys: ["NEW_PERM"],
      });

      expect(prisma.role.update).toHaveBeenCalled();
      expect(prisma.rolePermission.deleteMany).toHaveBeenCalledWith({ where: { roleId: "role-1" } });
      expect(prisma.rolePermission.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [{ roleId: "role-1", permissionKey: "NEW_PERM" }],
        })
      );
      expect(prisma.permissionVersion.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { value: { increment: 1 } } })
      );
    });
  });

  describe("listUsersWithRoles", () => {
    it("returns users", async () => {
      (prisma.user.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([mockUser]);

      const result = await securityAdminRepositoryPrisma.listUsersWithRoles({ includeDeleted: false });

      expect(result).toHaveLength(1);
      expect(result[0].email).toBe(mockUser.email);
    });
  });

  describe("createUser", () => {
    it("creates user", async () => {
      (prisma.user.create as ReturnType<typeof vi.fn>).mockResolvedValue(mockUser);

      const result = await securityAdminRepositoryPrisma.createUser({
        email: "test@example.com",
        passwordHash: "hash",
        name: "Test User",
        roleId: "role-1",
      });

      expect(result.id).toBe("user-1");
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ email: "test@example.com" }),
        })
      );
    });
  });
  describe("updateUser", () => {
    it("updates user fields", async () => {
      (prisma.user.update as ReturnType<typeof vi.fn>).mockResolvedValue(mockUser);
      await securityAdminRepositoryPrisma.updateUser({
        revision: { actorId: null },
        id: "user-1",
        email: "new@example.com",
        roleId: "role-2",
        name: "New Name",
      });
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-1" },
          data: expect.objectContaining({ email: "new@example.com", roleId: "role-2" }),
        })
      );
      expect(prisma.permissionVersion.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { value: { increment: 1 } } })
      );
    });

    it("enforceAdminFloor rolls back when no administrator remains after the update", async () => {
      (prisma.user.update as ReturnType<typeof vi.fn>).mockResolvedValue(mockUser);
      (prisma.user.count as ReturnType<typeof vi.fn>).mockResolvedValue(0);
      await expect(
        securityAdminRepositoryPrisma.updateUser({
          revision: { actorId: null },
          id: "user-1",
          email: "new@example.com",
          roleId: "role-2",
          name: "New Name",
          enforceAdminFloor: true,
        })
      ).rejects.toThrow("至少需要保留一位啟用中的管理者");
    });

    it("enforceAdminFloor commits when at least one administrator remains", async () => {
      (prisma.user.update as ReturnType<typeof vi.fn>).mockResolvedValue(mockUser);
      (prisma.user.count as ReturnType<typeof vi.fn>).mockResolvedValue(1);
      const result = await securityAdminRepositoryPrisma.updateUser({
        revision: { actorId: null },
        id: "user-1",
        email: "new@example.com",
        roleId: "role-2",
        name: "New Name",
        enforceAdminFloor: true,
      });
      expect(result.id).toBe("user-1");
    });

    it("enforceAdminFloor translates a Serializable write conflict (P2034) into a retryable conflict", async () => {
      (prisma.$transaction as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("write conflict", { code: "P2034", clientVersion: "5.22.0" })
      );
      await expect(
        securityAdminRepositoryPrisma.updateUser({
          revision: { actorId: null },
          id: "user-1",
          email: "new@example.com",
          roleId: "role-2",
          name: "New Name",
          enforceAdminFloor: true,
        })
      ).rejects.toThrow("操作發生並行衝突，請重試");
    });
  });

  describe("softDeleteUser", () => {
    it("sets deletedAt for user", async () => {
      (prisma.user.update as ReturnType<typeof vi.fn>).mockResolvedValue(mockUser);
      await securityAdminRepositoryPrisma.softDeleteUser("user-1");
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-1" },
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        })
      );
      expect(prisma.permissionVersion.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { value: { increment: 1 } } })
      );
    });
  });

  describe("softDeleteRole", () => {
    it("於交易內確認無指派使用者後設定 deletedAt", async () => {
      (prisma.user.count as ReturnType<typeof vi.fn>).mockResolvedValue(0);
      (prisma.role.update as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "role-1" });
      await securityAdminRepositoryPrisma.softDeleteRole("role-1");
      expect(prisma.role.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "role-1" },
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        })
      );
      expect(prisma.permissionVersion.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: { value: { increment: 1 } } })
      );
    });

    it("交易內重驗發現仍有指派使用者時擲出衝突且不刪除（關閉競態）", async () => {
      // 模擬計數後、刪除前有使用者被指派到此角色：交易內 count 回傳 > 0。
      (prisma.user.count as ReturnType<typeof vi.fn>).mockResolvedValue(2);
      await expect(securityAdminRepositoryPrisma.softDeleteRole("role-1")).rejects.toThrow("仍有 2 位啟用中的使用者");
      expect(prisma.role.update).not.toHaveBeenCalled();
    });

    it("將 Serializable 寫入衝突（P2034）轉譯為可重試的衝突", async () => {
      (prisma.$transaction as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("write conflict", { code: "P2034", clientVersion: "5.22.0" })
      );
      await expect(securityAdminRepositoryPrisma.softDeleteRole("role-1")).rejects.toThrow("操作發生並行衝突，請重試");
    });
  });

  describe("角色寫入的資料庫錯誤", () => {
    const failure = (code: string, field?: string) =>
      new Prisma.PrismaClientKnownRequestError("資料庫原文", { code, clientVersion: "test", meta: field ? uniqueConflict("Role", field) : undefined });
    const input = { key: "USED ", name: "角色", permissionKeys: [] };
    const update = (enforceAdminFloor = false) =>
      securityAdminRepositoryPrisma.updateRole({ ...input, id: "role-1", enforceAdminFloor, revision: { actorId: null } });
    const writes = [
      ["新增", () => securityAdminRepositoryPrisma.createRole(input)],
      ["更新", () => update()],
      ["移除管理權限的更新", () => update(true)],
    ] as const;

    it.each(writes)("%s 時代稱重複轉成 409，並分辨占用者是否已刪除", async (_name, write) => {
      vi.mocked(prisma.role.create).mockRejectedValue(failure("P2002", "key"));
      vi.mocked(prisma.role.update).mockRejectedValue(failure("P2002", "key"));

      vi.mocked(prisma.role.findUnique).mockResolvedValue({ name: "舊角色" } as never);
      await expect(write()).rejects.toMatchObject({
        status: 409,
        message: "角色代稱已被已刪除的角色「舊角色」使用，請在「已刪除的角色」復原後改掉它的代稱，或改用其他代稱",
      });
      expect(prisma.role.findUnique).toHaveBeenCalledWith({ where: { key: "USED", deletedAt: { not: null } }, select: { name: true } });

      vi.mocked(prisma.role.findUnique).mockResolvedValue(null);
      await expect(write()).rejects.toMatchObject({ status: 409, message: "角色代稱已被使用" });
    });

    it("更新或刪除不存在的角色轉成 404", async () => {
      vi.mocked(prisma.user.count).mockResolvedValue(0);
      vi.mocked(prisma.role.update).mockRejectedValue(failure("P2025"));
      for (const write of [() => update(), () => update(true), () => securityAdminRepositoryPrisma.softDeleteRole("role-1")]) {
        await expect(write()).rejects.toMatchObject({ status: 404, message: "角色不存在" });
      }
    });

    it("其他資料庫錯誤原樣拋出", async () => {
      const other = failure("P2003");
      vi.mocked(prisma.role.create).mockRejectedValue(other);
      vi.mocked(prisma.role.update).mockRejectedValue(other);
      for (const [, write] of writes) await expect(write()).rejects.toBe(other);
    });
  });

  describe("getRoleAuditState", () => {
    it("回傳更新前的 key/name/權限快照", async () => {
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
        key: "ADMIN",
        name: "管理員",
        perms: [{ permissionKey: "admin:access" }, { permissionKey: "audit:view" }],
      });
      const result = await securityAdminRepositoryPrisma.getRoleAuditState("role-1");
      expect(result).toEqual({ key: "ADMIN", name: "管理員", permissionKeys: ["admin:access", "audit:view"] });
    });

    it("角色不存在時回傳 null", async () => {
      (prisma.role.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      expect(await securityAdminRepositoryPrisma.getRoleAuditState("nope")).toBeNull();
    });
  });

  describe("getPermissionsVersion", () => {
    it("returns stored version value", async () => {
      (prisma.permissionVersion.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ value: 3 });
      expect(await securityAdminRepositoryPrisma.getPermissionsVersion()).toBe(3);
    });

    it("returns 0 when row not found", async () => {
      (prisma.permissionVersion.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      expect(await securityAdminRepositoryPrisma.getPermissionsVersion()).toBe(0);
    });
  });

  describe("getUserAuthSnapshot", () => {
    it("returns null when user/role deleted or missing", async () => {
      (prisma.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      expect(await securityAdminRepositoryPrisma.getUserAuthSnapshot("user-1")).toBeNull();
    });

    it("returns snapshot when user and role active", async () => {
      (prisma.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
        email: "user@example.com",
        name: "User",
        deletedAt: null,
        roleId: "role-1",
        role: { key: "admin", name: "Admin", deletedAt: null, perms: [{ permissionKey: "MANAGE_POSTS" }] },
      });
      const result = await securityAdminRepositoryPrisma.getUserAuthSnapshot("user-1");
      expect(result).toEqual({
        email: "user@example.com",
        name: "User",
        roleId: "role-1",
        roleKey: "admin",
        roleName: "Admin",
        permissionKeys: ["MANAGE_POSTS"],
      });
    });
  });

  describe("listActiveRoles", () => {
    it("returns non-deleted roles", async () => {
      (prisma.role.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([mockRole]);
      const result = await securityAdminRepositoryPrisma.listActiveRoles();
      expect(result).toHaveLength(1);
      expect(prisma.role.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { deletedAt: null } })
      );
    });
  });

  describe("listRolesWithPermissions", () => {
    it("returns roles with permissions", async () => {
      (prisma.role.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([mockRole]);
      const result = await securityAdminRepositoryPrisma.listRolesWithPermissions();
      expect(result).toHaveLength(1);
      expect(result[0].permissionKeys).toContain("MANAGE_POSTS");
      expect(result[0].activeUserCount).toBe(3);
      expect(prisma.role.findMany).toHaveBeenCalledWith(expect.objectContaining({
        include: expect.objectContaining({
          _count: { select: { users: { where: { deletedAt: null } } } },
        }),
      }));
    });
  });

  describe("listPermissions", () => {
    it("returns all permissions", async () => {
      (prisma.permission.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        { key: "P", name: "N", description: "D" }
      ]);
      const result = await securityAdminRepositoryPrisma.listPermissions();
      expect(result).toHaveLength(1);
    });
  });

  describe("countActiveUsers", () => {
    it("counts non-deleted users", async () => {
      (prisma.user.count as ReturnType<typeof vi.fn>).mockResolvedValue(5);
      expect(await securityAdminRepositoryPrisma.countActiveUsers()).toBe(5);
    });
  });
});
