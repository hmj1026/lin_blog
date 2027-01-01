import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSession } from "@/lib/auth";
import { toolsUseCases, toolDraftUseCases, ToolPublishError, ToolValidationError } from "@/modules/tools";
import { GET, POST } from "@/app/api/tools/route";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { DELETE as remove } from "@/app/api/tools/[id]/route";
import { POST as unpublish } from "@/app/api/tools/[id]/unpublish/route";
import { PUT } from "@/app/api/tools/[id]/draft/route";
import { POST as publish } from "@/app/api/tools/[id]/draft/publish/route";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
const context = { params: Promise.resolve({ id: "t1" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost/api/tools", { method, headers: { origin: "http://localhost" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

describe("工具後台 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
    vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  });
  it("列表需要權限且不快取", async () => {
    vi.spyOn(toolsUseCases, "listAdmin").mockResolvedValue([]);
    const response = await GET(request("GET"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await GET(request("GET"))).status).toBe(401);
  });
  it("建立時名稱與代稱必填", async () => {
    const create = vi.spyOn(toolsUseCases, "create");
    expect((await POST(request("POST", { kind: "CHECKLIST", slug: "", content: { name: "" } }))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
  it("沒有草稿時儲存必須提供公開版本", async () => {
    vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(null);
    const save = vi.spyOn(toolDraftUseCases, "save");
    expect((await PUT(request("PUT", { content: {}, revision: 0 }), context)).status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });
  it("欄位與上架問題保留在錯誤回應", async () => {
    vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(null);
    vi.spyOn(toolDraftUseCases, "save").mockRejectedValue(new ToolValidationError("name", "名稱錯誤"));
    expect(await (await PUT(request("PUT", { content: {}, revision: 0, publicRevision: 1 }), context)).json()).toMatchObject({ field: "name" });
    vi.spyOn(toolDraftUseCases, "publish").mockRejectedValue(new ToolPublishError([{ field: "name", message: "請填名稱" }]));
    expect(await (await publish(request("POST", { revision: 0, publicRevision: 1 }), context)).json()).toMatchObject({ problems: [{ field: "name", message: "請填名稱" }] });
  });
});

it("儲存後回傳草稿資訊與新的基準版本", async () => {
  vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(null);
  vi.spyOn(toolDraftUseCases, "save").mockResolvedValue({ revision: 0, baseRevision: 8, updatedAt: new Date("2027-01-01"), editorName: null } as never);
  vi.spyOn(toolsUseCases, "getAdmin").mockResolvedValue({ published: false } as never);
  const response = await PUT(request("PUT", { content: {}, revision: 0, publicRevision: 7 }), context);
  expect((await response.json()).data).toMatchObject({ revision: 0, baseRevision: 8, publicRevision: 8, editorName: null, updatedAt: "2027-01-01T00:00:00.000Z" });
});

it("沒有文章編輯權限時拒絕寫入", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access"] } } as never);
  expect((await POST(request("POST", {}))).status).toBe(403);
});

it("公開版本衝突回傳最新版本標頭", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  const { PublicContentChanged } = await import("@/lib/errors");
  vi.spyOn(toolDraftUseCases, "publish").mockRejectedValue(new PublicContentChanged(42));
  const response = await publish(request("POST", { revision: 0, publicRevision: 1 }), context);
  expect(response.status).toBe(428);
  expect(response.headers.get("x-public-revision")).toBe("42");
});

it("未上架工具發布時必須提供公開版本", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  vi.spyOn(toolsUseCases, "getAdmin").mockResolvedValue({ published: false } as never);
  const call = vi.spyOn(toolDraftUseCases, "publish");
  expect((await publish(request("POST", { revision: 0 }), context)).status).toBe(400);
  expect(call).not.toHaveBeenCalled();
});


it("發布、下架與刪除更新快取並記錄活動", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  vi.spyOn(toolDraftUseCases, "publish").mockResolvedValue({ publicRevision: 2 });
  vi.spyOn(toolsUseCases, "unpublish").mockResolvedValue({ slug: "actual" } as never);
  vi.spyOn(toolsUseCases, "remove").mockResolvedValue(undefined);
  expect((await publish(request("POST", { revision: 0, publicRevision: 1 }), context)).status).toBe(200);
  expect((await (await unpublish(request("POST"), context)).json()).data).toEqual({ slug: "actual" });
  expect((await remove(request("DELETE"), context)).status).toBe(200);
  for (const action of ["tool.published", "tool.unpublished", "tool.deleted"]) {
    expect(revalidatePublicContent).toHaveBeenCalledWith(action);
    expect(recordAuditEventSafely).toHaveBeenCalledWith(expect.objectContaining({ action, resourceType: "tool", resourceId: "t1" }));
  }
});

it("草稿版本衝突回 412", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  const { ApiException } = await import("@/lib/errors");
  vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(null);
  vi.spyOn(toolDraftUseCases, "save").mockRejectedValue(new ApiException("草稿已變更", 412));
  expect((await PUT(request("PUT", { content: {}, revision: 0, publicRevision: 1 }), context)).status).toBe(412);
});

it("已上架工具儲存草稿不回傳新的公開版本，也不更新公開快取", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  vi.mocked(revalidatePublicContent).mockClear();
  vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(null);
  vi.spyOn(toolDraftUseCases, "save").mockResolvedValue({ revision: 2, baseRevision: 7, updatedAt: new Date(), editorName: null } as never);
  vi.spyOn(toolsUseCases, "getAdmin").mockResolvedValue({ published: true } as never);
  const response = await PUT(request("PUT", { content: {}, revision: 0, publicRevision: 7 }), context);
  expect((await response.json()).data).not.toHaveProperty("publicRevision");
  expect(revalidatePublicContent).not.toHaveBeenCalled();
});

it("儲存公開版本衝突時回傳最新版本", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  const { PublicContentChanged } = await import("@/lib/errors");
  vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(null);
  vi.spyOn(toolDraftUseCases, "save").mockRejectedValue(new PublicContentChanged(42));
  const response = await PUT(request("PUT", { content: {}, revision: 0, publicRevision: 1 }), context);
  expect(response.status).toBe(428);
  expect(response.headers.get("x-public-revision")).toBe("42");
});

it("草稿讀取與儲存回傳最後編輯者和更新時間", async () => {
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } } as never);
  const meta = { revision: 3, baseRevision: 2, editorName: "編輯者", updatedAt: new Date("2027-01-01") };
  vi.spyOn(toolDraftUseCases, "get").mockResolvedValue(meta as never);
  vi.spyOn(toolDraftUseCases, "save").mockResolvedValue(meta as never);
  vi.spyOn(toolsUseCases, "getAdmin").mockResolvedValue({ published: true } as never);
  const { GET: getDraft } = await import("@/app/api/tools/[id]/draft/route");
  for (const response of [await getDraft(request("GET"), context), await PUT(request("PUT", { revision: 3 }), context)]) {
    expect((await response.json()).data).toMatchObject({ revision: 3, editorName: "編輯者", updatedAt: "2027-01-01T00:00:00.000Z" });
  }
});
