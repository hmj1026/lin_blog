import { expect, it, vi } from "vitest";
import { GET, PUT } from "@/app/api/site-pages/collaboration/route";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";
import { Request } from "./helpers/same-origin-request";

const { permission, get, update, audit, refresh } = vi.hoisted(() => ({
  permission: vi.fn(), get: vi.fn(), update: vi.fn(), audit: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: permission,
}));
vi.mock("@/lib/server-queries", () => ({ sitePagesQueries: { getCollaboration: get } }));
vi.mock("@/modules/site-pages", () => ({ sitePagesUseCases: { updateCollaboration: update } }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: audit, changedFieldNames: Object.keys }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: refresh }));

const ENDPOINT = "https://example.org/api/site-pages/collaboration";
const draft = { title: "草稿", content: "未公開內文", seoDescription: "內部內容", published: false };
const request = () => new Request(ENDPOINT, { method: "PUT", body: JSON.stringify(draft) });

it("拒絕無權限的讀寫且不存取草稿", async () => {
  permission.mockResolvedValue(new Response(null, { status: 403 }));
  expect((await GET(new Request(ENDPOINT))).status).toBe(403);
  expect((await PUT(request())).status).toBe(403);
  expect(permission.mock.calls).toEqual([["settings:manage"], ["settings:manage"]]);
  expect(get).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("管理員可讀寫草稿，儲存後重驗公開頁且稽核只記欄位名", async () => {
  permission.mockResolvedValue(null);
  get.mockResolvedValue(draft);
  update.mockResolvedValue(draft);
  expect(await (await GET(new Request(ENDPOINT))).json()).toEqual({ success: true, data: draft });
  expect(await (await PUT(request())).json()).toEqual({ success: true, data: draft });
  expect(update).toHaveBeenCalledWith(draft, { actorId: "u1" });
  expect(refresh).toHaveBeenCalledWith("page.collaboration_updated");
  const summary = { changedFields: ["title", "content", "seoDescription", "published"] };
  expect(audit).toHaveBeenCalledWith({ action: "page.collaboration_updated", resourceType: "site-page", resourceId: "collaboration", summary });
  expect(sanitizeAuditSummary(summary, "page.collaboration_updated")).toEqual(summary);
});
