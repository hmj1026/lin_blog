import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/modules/security-admin", () => ({
  securityAdminUseCases: {
    getPermissionsVersion: vi.fn(),
    getUserAuthSnapshot: vi.fn(),
  },
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/server/login-audit", () => ({ loginAudit: { succeeded: vi.fn(), failed: vi.fn() } }));

import { authOptions } from "@/lib/auth";
import { loginAudit } from "@/lib/server/login-audit";

const jwt = authOptions.callbacks.jwt as any;
import { prisma } from "@/lib/db";
import { securityAdminUseCases } from "@/modules/security-admin";
import { requirePermission } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    getSession: vi.fn(),
  };
});

describe("authOptions.callbacks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("jwt callback", () => {
    it("version-hit：版本號未變時不重新查詢資料庫，權限維持不變", async () => {
      const token: any = { sub: "u1", permissionsVersion: 5, permissions: ["posts:write"] };
      (securityAdminUseCases.getPermissionsVersion as any).mockResolvedValue(5);

      const result = await (authOptions.callbacks.jwt as any)({ token });

      expect(securityAdminUseCases.getUserAuthSnapshot).not.toHaveBeenCalled();
      expect(result.permissions).toEqual(["posts:write"]);
    });

    it("downgrade：版本號變動時重新查詢並反映權限被降級", async () => {
      const token: any = { sub: "u1", permissionsVersion: 5, permissions: ["posts:write"] };
      (securityAdminUseCases.getPermissionsVersion as any).mockResolvedValue(6);
      (securityAdminUseCases.getUserAuthSnapshot as any).mockResolvedValue({
        roleId: "r1",
        roleKey: "k",
        roleName: "n",
        permissionKeys: [],
      });

      const result = await (authOptions.callbacks.jwt as any)({ token });

      expect(result.permissions).toEqual([]);
      expect(result.permissionsVersion).toBe(6);

      const session: any = { user: {} };
      const sessionResult = await (authOptions.callbacks.session as any)({ session, token: result });
      expect(sessionResult.user.permissions).toEqual([]);

      (getSession as any).mockResolvedValue(sessionResult);
      const guard = await requirePermission("posts:write");
      expect(guard?.status).toBe(403);
    });

    it("token 缺少 sub（舊版/異常 token）：直接標記 invalid，不查詢資料庫", async () => {
      const token: any = { permissionsVersion: 5, permissions: ["posts:write"] };
      (securityAdminUseCases.getPermissionsVersion as any).mockResolvedValue(6);

      const result = await (authOptions.callbacks.jwt as any)({ token });

      expect(result.invalid).toBe(true);
      expect(result.permissions).toEqual([]);
      // 沒有 sub 就不應觸發使用者查詢
      expect(securityAdminUseCases.getUserAuthSnapshot).not.toHaveBeenCalled();
    });

    it("login 路徑：使用 authorize 傳入的 permissionsVersion，不重複查詢版本", async () => {
      const token: any = {};
      const user: any = {
        roleId: "r1",
        roleKey: "k",
        roleName: "n",
        permissions: ["posts:write"],
        permissionsVersion: 9,
      };

      const result = await (authOptions.callbacks.jwt as any)({ token, user });

      expect(result.permissionsVersion).toBe(9);
      expect(result.permissions).toEqual(["posts:write"]);
      expect(result.invalid).toBe(false);
      // authorize 已提供版本，jwt 不應再打一次 getPermissionsVersion
      expect(securityAdminUseCases.getPermissionsVersion).not.toHaveBeenCalled();
    });

    it("使用者或角色已被刪除：token 標記為 invalid，session 清空", async () => {
      const token: any = { sub: "u1", permissionsVersion: 5, permissions: ["posts:write"] };
      (securityAdminUseCases.getPermissionsVersion as any).mockResolvedValue(6);
      (securityAdminUseCases.getUserAuthSnapshot as any).mockResolvedValue(null);

      const result = await (authOptions.callbacks.jwt as any)({ token });

      expect(result.invalid).toBe(true);

      const session: any = { user: {} };
      const sessionResult = await (authOptions.callbacks.session as any)({ session, token: result });
      expect(sessionResult.user).toBeUndefined();
    });
  });
});

describe("以密碼登入", () => {
  // bcryptjs 2 產生的 $2a$ 雜湊；正式站既有使用者的密碼都是這種格式
  const LEGACY_HASH = "$2a$04$Y3hqUYAFJz9uI6vGFfl4bOD7DqXI8ytziMhDnnfDUVgexvL4hTNe6";
  const login = (password: string) =>
    (authOptions.providers[0] as any).options.authorize({ email: "a@example.com", password });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "u1",
      email: "a@example.com",
      password: LEGACY_HASH,
      deletedAt: null,
      role: { key: "ADMIN", name: "管理員", deletedAt: null, perms: [{ permissionKey: "posts:write" }] },
    } as any);
  });

  it("既有的 $2a$ 雜湊可以登入", async () => {
    await expect(login("既有密碼 old-2a")).resolves.toMatchObject({ id: "u1", permissions: ["posts:write"] });
  });

  it("密碼錯誤時拒絕", async () => {
    await expect(login("既有密碼 old-2b")).resolves.toBeNull();
  });

  it("成功與失敗只把帳號識別碼交給登入紀錄", async () => {
    await login("既有密碼 old-2a");
    expect(vi.mocked(loginAudit.succeeded).mock.calls).toEqual([["u1"]]);
    expect(loginAudit.failed).not.toHaveBeenCalled();
    await login("既有密碼 old-2b");
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    await expect(login("任意")).resolves.toBeNull();
    expect(vi.mocked(loginAudit.failed).mock.calls).toEqual([["u1"], [null]]);
  });

  it("已停用的帳號密碼正確仍拒絕，並計入失敗", async () => {
    const user = await prisma.user.findUnique({ where: { id: "u1" } });
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, deletedAt: new Date() } as any);
    await expect(login("既有密碼 old-2a")).resolves.toBeNull();
    expect(vi.mocked(loginAudit.failed).mock.calls).toEqual([["u1"]]);
  });
});

describe("帳號復原後的舊登入", () => {
  const snapshot = { roleId: "r", roleKey: "R", roleName: "角色", permissionKeys: ["admin:access"], sessionsValidFrom: new Date("2026-01-02") };
  const refresh = (token: object) => jwt({ token: { sub: "u", permissionsVersion: 1, ...token } });

  beforeEach(() => {
    (securityAdminUseCases.getPermissionsVersion as any).mockResolvedValue(2);
    (securityAdminUseCases.getUserAuthSnapshot as any).mockResolvedValue(snapshot);
  });

  it.each([
    ["復原前的登入失效", { loginAt: Date.parse("2026-01-01") }, true],
    ["沒有登入時間的舊憑證失效", {}, true],
    ["復原後的登入有效", { loginAt: Date.parse("2026-01-03") }, false],
  ])("%s", async (_name, token, invalid) => {
    const result = await refresh(token);
    expect(result.invalid).toBe(invalid);
    expect(result.permissions).toEqual(invalid ? [] : ["admin:access"]);
  });

  it("從未復原過的帳號不受影響", async () => {
    (securityAdminUseCases.getUserAuthSnapshot as any).mockResolvedValue({ ...snapshot, sessionsValidFrom: null });
    expect((await refresh({})).invalid).toBe(false);
  });
});
