import { expect, it, vi } from "vitest";
import { GET, PUT } from "@/app/api/site-pages/collaboration/route";
import { conflict } from "@/lib/errors";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";
import { Request } from "./helpers/same-origin-request";

const { permission, get, publish, audit, refresh } = vi.hoisted(() => ({
  permission: vi.fn(), get: vi.fn(), publish: vi.fn(), audit: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: permission,
}));
vi.mock("@/lib/server-queries", () => ({ sitePagesQueries: { getCollaboration: get } }));
vi.mock("@/modules/page-drafts", () => ({ pageDraftUseCases: { publishDirect: publish } }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: audit }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: refresh }));

const ENDPOINT = "https://example.org/api/site-pages/collaboration";
const page = { title: "草稿", content: "未公開內文", seoDescription: "內部內容", published: false };
const request = () => new Request(ENDPOINT, { method: "PUT", body: JSON.stringify(page) });

it("拒絕無權限的讀寫且不存取內容", async () => {
  permission.mockResolvedValue(new Response(null, { status: 403 }));
  expect((await GET(new Request(ENDPOINT))).status).toBe(403);
  expect((await PUT(request())).status).toBe(403);
  expect(permission.mock.calls).toEqual([["settings:manage"], ["settings:manage"]]);
  expect(get).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it("管理員可讀取與直接儲存，儲存後重驗公開頁且稽核只記改變的欄位名", async () => {
  permission.mockResolvedValue(null);
  get.mockResolvedValue(page);
  publish.mockResolvedValue({ changedFields: ["title", "published"] });
  expect(await (await GET(new Request(ENDPOINT))).json()).toEqual({ success: true, data: page });
  expect(await (await PUT(request())).json()).toEqual({ success: true, data: page });
  expect(publish).toHaveBeenCalledWith("collaboration", page, "u1");
  expect(refresh).toHaveBeenCalledWith("page.collaboration_updated");
  const summary = { changedFields: ["title", "published"] };
  expect(audit).toHaveBeenCalledWith({ action: "page.collaboration_updated", resourceType: "site-page", resourceId: "collaboration", summary });
  expect(sanitizeAuditSummary(summary, "page.collaboration_updated")).toEqual(summary);
});

it("已有未發布的草稿時回 409，不清除快取也不留稽核", async () => {
  permission.mockResolvedValue(null);
  vi.clearAllMocks();
  publish.mockRejectedValue(conflict("已有未發布的草稿"));
  expect((await PUT(request())).status).toBe(409);
  expect(refresh).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
});
