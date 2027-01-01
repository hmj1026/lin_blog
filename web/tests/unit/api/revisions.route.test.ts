import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list } from "@/app/api/revisions/[resource]/[resourceId]/route";
import { GET as detail, POST as restore } from "@/app/api/revisions/[resource]/[resourceId]/[revisionId]/route";
import { getSession } from "@/lib/auth";
import { notFoundError } from "@/lib/errors";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";
import { DRAFT_PAGES } from "@/modules/page-drafts/client";
import { revisionsUseCases } from "@/modules/revisions";
import { REVISION_FIELDS } from "@/modules/revisions/fields";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));

const PERMISSIONS = {
  tool: "posts:write", homepage: "settings:manage", "site-settings": "settings:manage", about: "settings:manage", collaboration: "settings:manage",
  industry: "settings:manage", category: "categories:manage", tag: "tags:manage", role: "roles:manage", user: "users:manage",
};
const signIn = (...permissions: string[]) =>
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", ...permissions] } } as never);
const params = (resource: string, revisionId = "7") => ({ params: Promise.resolve({ resource, resourceId: "default", revisionId }) });
const request = (origin = "http://localhost") => new Request("http://localhost/api/revisions", { method: "POST", headers: { origin } });

describe("變更紀錄 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
    vi.spyOn(revisionsUseCases, "listRevisions").mockResolvedValue([]);
    vi.spyOn(revisionsUseCases, "describeRevision").mockResolvedValue({
      id: 7, kind: "UPDATE", createdAt: new Date(), actor: null, changes: [],
    });
    vi.spyOn(revisionsUseCases, "restoreRevision").mockResolvedValue({ fields: ["sections"], audit: {} });
  });

  it.each(Object.entries(PERMISSIONS))("%s 需要 %s 才能檢視與還原", async (resource, permission) => {
    signIn(...Object.values(PERMISSIONS).filter((other) => other !== permission));
    for (const response of [await list(request(), params(resource)), await detail(request(), params(resource)), await restore(request(), params(resource))]) {
      expect(response.status).toBe(403);
    }
    expect(revisionsUseCases.restoreRevision).not.toHaveBeenCalled();
    signIn(permission);
    for (const response of [await list(request(), params(resource)), await detail(request(), params(resource)), await restore(request(), params(resource))]) {
      expect(response.status).toBe(200);
    }
  });

  it.each([
    ["homepage", ["posts:write"], true],
    ["homepage", [], false],
    ["about", ["posts:write"], false],
  ] as const)("比較 %s 時依權限 %j 決定能否顯示未公開標題", async (resource, permissions, allowed) => {
    signIn("pages:draft", ...permissions);
    await detail(request(), params(resource));
    expect(revisionsUseCases.describeRevision).toHaveBeenCalledWith(resource, "default", 7, { canReadUnpublishedPosts: allowed });
    expect(getSession).toHaveBeenCalledTimes(resource === "homepage" ? 2 : 1);
  });

  it("未登入時拒絕還原，保留原本的未授權回應", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    const response = await restore(request(), params("site-settings"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ success: false, message: "未授權" });
    expect(revisionsUseCases.restoreRevision).not.toHaveBeenCalled();
  });

  it.each([false, true])("還原訂閱設定時正確傳入設定權限（%s）", async (allowed) => {
    signIn("settings:manage", ...(allowed ? ["subscribers:configure"] : []));
    vi.mocked(revisionsUseCases.restoreRevision).mockImplementationOnce(async (_resource, _id, _revision, _by, options) => {
      const check = options?.canConfigureNewsletter;
      if (typeof check !== "function") throw new Error("缺少訂閱設定權限檢查");
      return await check() ? { fields: ["showNewsletter"], audit: {} } : { missingPermission: "subscribers:configure" };
    });
    const response = await restore(request(), params("site-settings"));
    expect(response.status).toBe(allowed ? 200 : 403);
    if (!allowed) {
      expect(await response.json()).toEqual({ success: false, message: "禁止存取" });
      expect(recordAuditEventSafely).not.toHaveBeenCalled();
      expect(revalidatePublicContent).not.toHaveBeenCalled();
    }
  });

  it("版本清單與比較的回應不可快取，包含拒絕的回應", async () => {
    signIn("settings:manage");
    const allowed = [await list(request(), params("about")), await detail(request(), params("about"))];
    signIn("posts:write");
    const denied = [await list(request(), params("about")), await detail(request(), params("about"))];
    for (const response of [...allowed, ...denied]) expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("還原只接受同源請求", async () => {
    signIn("settings:manage");
    expect((await restore(request("https://evil.example"), params("homepage"))).status).toBe(403);
    expect(revisionsUseCases.restoreRevision).not.toHaveBeenCalled();
  });

  it("不支援的項目與無效編號回傳 404", async () => {
    signIn("settings:manage");
    expect((await list(request(), params("constructor"))).status).toBe(404);
    expect((await restore(request(), params("post"))).status).toBe(404);
    for (const id of ["0", "abc", "99999999999"]) expect((await detail(request(), params("homepage", id))).status).toBe(404);
    vi.mocked(revisionsUseCases.restoreRevision).mockRejectedValue(notFoundError("變更紀錄不存在"));
    expect((await restore(request(), params("homepage"))).status).toBe(404);
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it.each(DRAFT_PAGES)("只有草稿權限的人可檢視與還原 %s，但不能還原其他項目", async (resource) => {
    signIn("pages:draft");
    for (const response of [await list(request(), params(resource)), await detail(request(), params(resource)), await restore(request(), params(resource))]) {
      expect(response.status).toBe(200);
    }
    // 還原只放進草稿，公開頁快取不變
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect((await restore(request(), params("site-settings"))).status).toBe(403);
    expect((await restore(request("https://evil.example"), params(resource))).status).toBe(403);
  });

  it("取代草稿的同意由請求內容帶入，沒有內容時視為未同意", async () => {
    signIn("pages:draft");
    await restore(request(), params("homepage"));
    const by = { actorId: "u1", kind: "RESTORE" };
    expect(revisionsUseCases.restoreRevision).toHaveBeenLastCalledWith(
      "homepage", "default", 7, by, expect.objectContaining({ replaceDraft: false, draftRevision: 0 }),
    );
    const confirmed = new Request("http://localhost/api/revisions", {
      method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify({ replaceDraft: true, draftRevision: 4 }),
    });
    await restore(confirmed, params("homepage"));
    expect(revisionsUseCases.restoreRevision).toHaveBeenLastCalledWith(
      "homepage", "default", 7, by, expect.objectContaining({ replaceDraft: true, draftRevision: 4 }),
    );
  });

  it("還原後更新公開頁，稽核只記錄欄位名稱；草稿頁面、角色與使用者不影響公開頁", async () => {
    signIn("settings:manage", "users:manage");
    await restore(request(), params("homepage"));
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    const summary = { changedFields: ["sections"], scope: "homepage", referenceIds: ["7"] };
    expect(recordAuditEventSafely).toHaveBeenCalledWith({ action: "revision.restored", resourceType: "site-appearance", resourceId: "default", summary });
    expect(sanitizeAuditSummary(summary, "revision.restored")).toEqual(summary);
    await restore(request(), params("site-settings"));
    expect(revalidatePublicContent).toHaveBeenCalledWith("revision.restored");
    vi.mocked(revalidatePublicContent).mockClear();
    vi.mocked(revisionsUseCases.restoreRevision).mockResolvedValue({ fields: ["roleId"], audit: { fromRoleId: "editor", toRoleId: "admin" } });
    await restore(request(), params("user"));
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    const userSummary = { changedFields: ["roleId"], scope: "user", referenceIds: ["7"], fromRoleId: "editor", toRoleId: "admin" };
    expect(recordAuditEventSafely).toHaveBeenLastCalledWith(expect.objectContaining({ action: "user.reverted", summary: userSummary }));
    expect(sanitizeAuditSummary(userSummary, "user.reverted")).toEqual(userSummary);
  });

  it("還原工具記錄工具與欄位", async () => {
    signIn("posts:write");
    vi.mocked(revisionsUseCases.restoreRevision).mockResolvedValue({ fields: ["slug", "content"], audit: {} });
    expect((await restore(request(), params("tool"))).status).toBe(200);
    expect(recordAuditEventSafely).toHaveBeenCalledWith({ action: "revision.restored", resourceType: "tool", resourceId: "default", summary: { changedFields: ["slug", "content"], scope: "tool", referenceIds: ["7"] } });
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it("一次還原大量欄位時，稽核列出全部欄位", () => {
    const changedFields = [...REVISION_FIELDS["site-settings"]];
    expect(sanitizeAuditSummary({ changedFields }, "revision.restored")).toEqual({ changedFields });
  });
});
