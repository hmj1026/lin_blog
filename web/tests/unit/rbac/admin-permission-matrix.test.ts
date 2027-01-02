import { beforeEach, describe, expect, it, vi } from "vitest";

import { requirePermission } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(),
}));

type RoleKey = "ADMIN" | "EDITOR" | "ANALYTICS_VIEWER" | "NO_PERMISSIONS";

type PermissionFixture = {
  permission: string;
  allowedRoles: RoleKey[];
};

const rolePermissions: Record<RoleKey, string[]> = {
  ADMIN: [
    "admin:access",
    "posts:write",
    "analytics:view",
    "analytics:view_sensitive",
    "subscribers:view",
    "categories:manage",
    "tags:manage",
    "uploads:write",
    "users:manage",
    "roles:manage",
    "settings:manage",
  ],
  EDITOR: ["admin:access", "posts:write", "categories:manage", "tags:manage", "uploads:write"],
  ANALYTICS_VIEWER: ["admin:access", "analytics:view"],
  NO_PERMISSIONS: [],
};

const permissionMatrix: PermissionFixture[] = [
  {
    permission: "posts:write",
    allowedRoles: ["ADMIN", "EDITOR"],
  },
  {
    permission: "analytics:view",
    allowedRoles: ["ADMIN", "ANALYTICS_VIEWER"],
  },
  {
    permission: "analytics:view_sensitive",
    allowedRoles: ["ADMIN"],
  },
  {
    permission: "subscribers:view",
    allowedRoles: ["ADMIN"],
  },
  {
    permission: "categories:manage",
    allowedRoles: ["ADMIN", "EDITOR"],
  },
  {
    permission: "tags:manage",
    allowedRoles: ["ADMIN", "EDITOR"],
  },
  {
    permission: "uploads:write",
    allowedRoles: ["ADMIN", "EDITOR"],
  },
  {
    permission: "users:manage",
    allowedRoles: ["ADMIN"],
  },
  {
    permission: "roles:manage",
    allowedRoles: ["ADMIN"],
  },
  {
    permission: "settings:manage",
    allowedRoles: ["ADMIN"],
  },
];

/** 建立只含權限快照的測試 session。 */
function sessionFor(role: RoleKey) {
  return {
    user: {
      id: role.toLowerCase(),
      roleId: `${role.toLowerCase()}-role`,
      permissions: rolePermissions[role],
    },
  };
}

describe("admin permission matrix", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(permissionMatrix)(
    "$permission 只有指定角色能通過",
    async ({ permission, allowedRoles }) => {
      for (const role of Object.keys(rolePermissions) as RoleKey[]) {
        const session = sessionFor(role);
        const expected = allowedRoles.includes(role);

        expect(sessionHasPermission(session as never, permission), `${role} route access`).toBe(expected);

        vi.mocked(getSession).mockResolvedValueOnce(session as never);
        const apiResult = await requirePermission(permission);
        expect(apiResult?.status ?? 200, `${role} API access`).toBe(expected ? 200 : 403);
      }
    }
  );

  it("returns 401 for an unauthenticated API session", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);

    const result = await requirePermission("admin:access");

    expect(result?.status).toBe(401);
  });

  it("拒絕擁有領域權限但缺 admin:access 的角色（403）", async () => {
    // 角色被授予 posts:write 卻沒有 admin:access → 不得直接呼叫後台 API。
    vi.mocked(getSession).mockResolvedValueOnce({
      user: { id: "no-access", roleId: "no-access-role", permissions: ["posts:write", "uploads:write"] },
    } as never);

    const result = await requirePermission("posts:write");

    expect(result?.status).toBe(403);
  });
});
