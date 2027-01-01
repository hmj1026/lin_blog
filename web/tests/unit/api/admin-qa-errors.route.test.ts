import { beforeEach, describe, expect, it, vi } from "vitest";
import { conflict, notFoundError } from "@/lib/errors";
import { POST as postRole } from "@/app/api/roles/route";
import { DELETE as deleteRole, PUT as putRole } from "@/app/api/roles/[id]/route";
import { POST as postUpload } from "@/app/api/uploads/route";
import { securityAdminUseCases } from "@/modules/security-admin";
import { Request } from "./helpers/same-origin-request";

vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: async () => null,
}));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/modules/media", () => ({ mediaUseCases: {} }));
vi.mock("@/modules/security-admin", () => ({
  securityAdminUseCases: { createRole: vi.fn(), updateRoleWithAudit: vi.fn(), softDeleteRole: vi.fn() },
}));

const context = { params: Promise.resolve({ id: "x" }) };
const request = (body: unknown = {}) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const result = async (response: Response) => ({ status: response.status, message: (await response.json()).message as string });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("角色的錯誤回應", () => {
  const role = { key: "USED", name: "角色", permissionKeys: [] };

  it("新增與更新回 409", async () => {
    vi.mocked(securityAdminUseCases.createRole).mockRejectedValue(conflict("角色代稱已被使用"));
    vi.mocked(securityAdminUseCases.updateRoleWithAudit).mockRejectedValue(conflict("角色代稱已被使用"));

    for (const response of [await postRole(request(role)), await putRole(request(role), context)]) {
      expect(await result(response)).toEqual({ status: 409, message: "角色代稱已被使用" });
    }
  });

  it("修改或刪除不存在的角色回 404", async () => {
    vi.mocked(securityAdminUseCases.updateRoleWithAudit).mockRejectedValue(notFoundError("角色不存在"));
    vi.mocked(securityAdminUseCases.softDeleteRole).mockRejectedValue(notFoundError("角色不存在"));

    for (const response of [await putRole(request(role), context), await deleteRole(request(), context)]) {
      expect(await result(response)).toEqual({ status: 404, message: "角色不存在" });
    }
  });
});

it("上傳不是 multipart 時回 400", async () => {
  expect((await postUpload(request({}))).status).toBe(400);
});
