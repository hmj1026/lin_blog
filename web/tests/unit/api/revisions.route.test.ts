import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list } from "@/app/api/revisions/[resource]/[resourceId]/route";
import { GET as detail, POST as restore } from "@/app/api/revisions/[resource]/[resourceId]/[revisionId]/route";
import { getSession } from "@/lib/auth";
import { notFoundError } from "@/lib/errors";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { REVISION_FIELD_LABELS, formatRevisionValue } from "@/lib/server/revision-labels";
import { describeRevision, restoreRevision } from "@/lib/server/revisions";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";
import { revisionsUseCases } from "@/modules/revisions";
import { REVISION_FIELDS } from "@/modules/revisions/domain/revision";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server/revisions", async (original) => ({
  ...(await original<typeof import("@/lib/server/revisions")>()), describeRevision: vi.fn(), restoreRevision: vi.fn(),
}));

const PERMISSIONS = {
  homepage: "settings:manage", "site-settings": "settings:manage", about: "settings:manage", collaboration: "settings:manage",
  category: "categories:manage", tag: "tags:manage", role: "roles:manage", user: "users:manage",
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
    vi.mocked(describeRevision).mockResolvedValue({ changes: [] } as never);
    vi.mocked(restoreRevision).mockResolvedValue({ fields: ["sections"], audit: {} });
  });

  it.each(Object.entries(PERMISSIONS))("%s 需要 %s 才能檢視與還原", async (resource, permission) => {
    signIn(...Object.values(PERMISSIONS).filter((other) => other !== permission));
    for (const response of [await list(request(), params(resource)), await detail(request(), params(resource)), await restore(request(), params(resource))]) {
      expect(response.status).toBe(403);
    }
    expect(restoreRevision).not.toHaveBeenCalled();
    signIn(permission);
    for (const response of [await list(request(), params(resource)), await detail(request(), params(resource)), await restore(request(), params(resource))]) {
      expect(response.status).toBe(200);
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
    expect(restoreRevision).not.toHaveBeenCalled();
  });

  it("不支援的項目與無效編號回傳 404", async () => {
    signIn("settings:manage");
    expect((await list(request(), params("constructor"))).status).toBe(404);
    expect((await restore(request(), params("post"))).status).toBe(404);
    for (const id of ["0", "abc", "99999999999"]) expect((await detail(request(), params("homepage", id))).status).toBe(404);
    vi.mocked(restoreRevision).mockRejectedValue(notFoundError("變更紀錄不存在"));
    expect((await restore(request(), params("homepage"))).status).toBe(404);
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it.each(["homepage", "about"])("只有草稿權限的人可檢視與還原 %s，但不能還原其他項目", async (resource) => {
    signIn("pages:draft");
    for (const response of [await list(request(), params(resource)), await detail(request(), params(resource)), await restore(request(), params(resource))]) {
      expect(response.status).toBe(200);
    }
    expect((await restore(request(), params("collaboration"))).status).toBe(403);
    expect((await restore(request("https://evil.example"), params(resource))).status).toBe(403);
  });

  it("取代草稿的同意由請求內容帶入，沒有內容時視為未同意", async () => {
    signIn("pages:draft");
    await restore(request(), params("homepage"));
    expect(restoreRevision).toHaveBeenLastCalledWith("homepage", "default", 7, { replaceDraft: false, draftRevision: 0 });
    const confirmed = new Request("http://localhost/api/revisions", {
      method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify({ replaceDraft: true, draftRevision: 4 }),
    });
    await restore(confirmed, params("homepage"));
    expect(restoreRevision).toHaveBeenLastCalledWith("homepage", "default", 7, { replaceDraft: true, draftRevision: 4 });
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
    vi.mocked(restoreRevision).mockResolvedValue({ fields: ["roleId"], audit: { fromRoleId: "editor", toRoleId: "admin" } });
    await restore(request(), params("user"));
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    const userSummary = { changedFields: ["roleId"], scope: "user", referenceIds: ["7"], fromRoleId: "editor", toRoleId: "admin" };
    expect(recordAuditEventSafely).toHaveBeenLastCalledWith(expect.objectContaining({ summary: userSummary }));
    expect(sanitizeAuditSummary(userSummary, "revision.restored")).toEqual(userSummary);
  });

  it("一次還原大量欄位時，稽核列出全部欄位", () => {
    const changedFields = [...REVISION_FIELDS["site-settings"]];
    expect(sanitizeAuditSummary({ changedFields }, "revision.restored")).toEqual({ changedFields });
  });

  it("可保存的欄位都有名稱，且不含憑證", () => {
    const fields = Object.values(REVISION_FIELDS).flat();
    expect(fields.filter((field) => !REVISION_FIELD_LABELS[field])).toEqual([]);
    expect(fields.filter((field) => /password|token|hash|secret|credential/i.test(field))).toEqual([]);
  });

  it("以文字呈現布林、空白與用途", () => {
    expect([formatRevisionValue("showLine", true), formatRevisionValue("siteName", ""), formatRevisionValue("purpose", "LIFE")])
      .toEqual(["是", "（空白）", "生活"]);
  });
});
