import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/session/admin-entry/route";
import { getSession } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/modules/security-admin", () => ({ securityAdminUseCases: {} }));

const user = { email: "admin@example.com", roleName: "管理員", roleKey: "ADMIN", roleId: "r1" };

describe("GET /api/session/admin-entry", () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([
    ["沒有 session", null, null],
    ["沒有 admin:access", { user: { ...user, permissions: ["posts:write"] } }, null],
    [
      "有 admin:access",
      { user: { ...user, permissions: ["admin:access"] } },
      { email: "admin@example.com", roleName: "管理員" },
    ],
    [
      "沒有角色名稱時用角色鍵",
      { user: { ...user, roleName: undefined, permissions: ["admin:access"] } },
      { email: "admin@example.com", roleName: "ADMIN" },
    ],
  ])("%s", async (_name, session, adminUser) => {
    vi.mocked(getSession).mockResolvedValue(session);

    const response = await GET();

    expect((await response.json()).data).toEqual({ adminUser });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
