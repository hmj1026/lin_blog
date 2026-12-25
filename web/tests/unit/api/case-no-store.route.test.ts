import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as exportRoute } from "@/app/api/posts/export/route";
import { GET as postRoute } from "@/app/api/posts/[id]/route";
import { GET as versionRoute } from "@/app/api/posts/[id]/versions/[versionId]/route";

const state = vi.hoisted(() => ({ admin: true }));

vi.mock("@/lib/api-utils", async (original) => ({
  ...(await original<typeof import("@/lib/api-utils")>()),
  requirePermission: vi.fn(async () => (state.admin ? null : new Response(null, { status: 401 }))),
}));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    exportPosts: async () => [],
    getPostById: async () => ({ id: "p1", type: "CASE", status: "PUBLISHED", categories: [], tags: [], caseData: {} }),
    getPostVersion: async () => ({ id: "v1", title: "版本", createdAt: new Date(), snapshot: {} }),
  },
  siteSettingsQueries: { getDefault: async () => null },
}));
vi.mock("@/modules/posts", () => ({ isReadablePost: () => true, isVisibleCategory: () => true, postsUseCases: {} }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn(async () => null) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));

const context = { params: Promise.resolve({ id: "p1", versionId: "v1" }) };
const request = (path: string) => new Request(`http://localhost${path}`);

describe("含未公開資料的回應不可快取", () => {
  beforeEach(() => {
    state.admin = true;
  });

  it.each([
    ["JSON 匯出", () => exportRoute(request("/api/posts/export") as never)],
    ["Markdown 匯出", () => exportRoute(request("/api/posts/export?format=markdown") as never)],
    ["後台讀取單篇", () => postRoute(request("/api/posts/p1"), context)],
    ["版本詳情", () => versionRoute(request("/api/posts/p1/versions/v1"), context)],
  ])("%s", async (_name, call) => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
