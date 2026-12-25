import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCategory } from "@/app/api/categories/route";
import { DELETE as deleteCategory, PUT as putCategory } from "@/app/api/categories/[id]/route";
import { POST as postTag } from "@/app/api/tags/route";
import { DELETE as deleteTag, PUT as putTag } from "@/app/api/tags/[id]/route";
import { POST as postRole } from "@/app/api/roles/route";
import { DELETE as deleteRole, PUT as putRole } from "@/app/api/roles/[id]/route";
import { POST as postUpload } from "@/app/api/uploads/route";
import { postsUseCases } from "@/modules/posts";
import { securityAdminUseCases } from "@/modules/security-admin";
import { Request } from "./helpers/same-origin-request";

vi.mock("@/lib/server/admin-mutation", () => ({ requireAdminMutation: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/modules/media", () => ({ mediaUseCases: {} }));
vi.mock("@/modules/posts", () => ({
  postsUseCases: {
    createCategory: vi.fn(), updateCategory: vi.fn(), removeCategory: vi.fn(), listAllCategories: vi.fn(),
    createTag: vi.fn(), updateTag: vi.fn(), removeTag: vi.fn(), listAllTags: vi.fn(),
  },
}));
vi.mock("@/modules/security-admin", () => ({
  securityAdminUseCases: { createRole: vi.fn(), updateRole: vi.fn(), softDeleteRole: vi.fn(), getRoleAuditState: vi.fn(), listDeletedRoles: vi.fn() },
}));

const prismaError = (code: string) => Object.assign(new Error(code), { code });
const context = { params: Promise.resolve({ id: "x" }) };
const request = (body: unknown = {}) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const result = async (response: Response) => ({ status: response.status, message: (await response.json()).message as string });
const taxonomy = { slug: "used", name: "名稱" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(postsUseCases.listAllCategories).mockResolvedValue([]);
  vi.mocked(postsUseCases.listAllTags).mockResolvedValue([]);
  vi.mocked(securityAdminUseCases.listDeletedRoles).mockResolvedValue([]);
});

describe.each([
  ["分類", postCategory, putCategory, deleteCategory, "createCategory", "updateCategory", "removeCategory", "listAllCategories"],
  ["標籤", postTag, putTag, deleteTag, "createTag", "updateTag", "removeTag", "listAllTags"],
] as const)("%s 的錯誤回應", (label, post, put, remove, create, update, removeUseCase, list) => {
  it("代稱重複時回 409", async () => {
    vi.mocked(postsUseCases[create]).mockRejectedValue(prismaError("P2002"));
    vi.mocked(postsUseCases[update]).mockRejectedValue(prismaError("P2002"));

    for (const response of [await post(request(taxonomy)), await put(request(taxonomy), context)]) {
      expect(await result(response)).toEqual({ status: 409, message: "代稱已被使用" });
    }
  });

  it("占用者在垃圾桶時指出要到垃圾桶處理", async () => {
    vi.mocked(postsUseCases[create]).mockRejectedValue(prismaError("P2002"));
    vi.mocked(postsUseCases[list]).mockResolvedValue([{ slug: "used", name: "舊項目", deletedAt: new Date() }] as never);

    const { status, message } = await result(await post(request(taxonomy)));

    expect(status).toBe(409);
    expect(message).toContain(`垃圾桶中的${label}「舊項目」`);
  });

  it("刪除不存在的項目回 404", async () => {
    vi.mocked(postsUseCases[removeUseCase]).mockRejectedValue(prismaError("P2025"));

    expect((await remove(request(), context)).status).toBe(404);
  });
});

describe("角色的錯誤回應", () => {
  const role = { key: "USED", name: "角色", permissionKeys: [] };

  it("新增與更新回 409", async () => {
    vi.mocked(securityAdminUseCases.createRole).mockRejectedValue(prismaError("P2002"));
    vi.mocked(securityAdminUseCases.updateRole).mockRejectedValue(prismaError("P2002"));

    for (const response of [await postRole(request(role)), await putRole(request(role), context)]) {
      expect(await result(response)).toEqual({ status: 409, message: "角色代稱已被使用" });
    }
  });

  it("修改或刪除不存在的角色回 404", async () => {
    vi.mocked(securityAdminUseCases.updateRole).mockRejectedValue(prismaError("P2025"));
    vi.mocked(securityAdminUseCases.softDeleteRole).mockRejectedValue(prismaError("P2025"));

    for (const response of [await putRole(request(role), context), await deleteRole(request(), context)]) {
      expect(await result(response)).toEqual({ status: 404, message: "角色不存在" });
    }
  });

  it("占用者已刪除時指出要到已刪除的角色處理", async () => {
    vi.mocked(securityAdminUseCases.createRole).mockRejectedValue(prismaError("P2002"));
    vi.mocked(securityAdminUseCases.listDeletedRoles).mockResolvedValue([{ id: "r", key: "USED", name: "舊角色" }] as never);

    expect((await result(await postRole(request(role)))).message).toContain("已刪除的角色「舊角色」");
  });
});

it("上傳不是 multipart 時回 400", async () => {
  expect((await postUpload(request({}))).status).toBe(400);
});
