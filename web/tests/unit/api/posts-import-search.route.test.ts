import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn().mockResolvedValue(true) }));
import { POST } from "@/app/api/posts/import/route";
import { GET } from "@/app/api/search/route";
import { requirePermission, jsonOk, jsonError } from "@/lib/api-utils";
import { postsQueries, discoveryQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { NextRequest } from "next/server";
import { logger } from "@/lib/logger";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

vi.mock("@/lib/api-utils", () => ({
  requirePermission: vi.fn(),
  jsonOk: vi.fn((data) => Response.json({ success: true, data })),
  jsonError: vi.fn((msg, status) => Response.json({ success: false, message: msg }, { status })),
}));

vi.mock("@/lib/server-queries", () => ({
  discoveryQueries: {
    searchPublicPosts: vi.fn(),
  },
}));

vi.mock("@/modules/posts", () => ({
  postsUseCases: {
    importPosts: vi.fn(),
  },
}));

describe("Posts Import API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
  });

  describe("POST /api/posts/import", () => {
    it("should return auth error if not authorized", async () => {
      (requirePermission as any).mockResolvedValue(
        Response.json({ success: false }, { status: 401 })
      );

      const req = new Request("http://localhost/api/posts/import", { headers: { origin: "http://localhost" },
        method: "POST",
        body: JSON.stringify({ posts: [] }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
    });

    it("should return 400 if no posts provided", async () => {
      (requirePermission as any).mockResolvedValue(null);

      const req = new Request("http://localhost/api/posts/import", { headers: { origin: "http://localhost" },
        method: "POST",
        body: JSON.stringify({ posts: [] }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("rejects unexpected mode values before invoking the use case", async () => {
      // importPosts 將任何非 skip 值視為覆寫，未驗證會造成實際覆寫卻無 import_overwrite 稽核。
      (requirePermission as any).mockResolvedValue(null);

      const req = new Request("http://localhost/api/posts/import", { headers: { origin: "http://localhost" },
        method: "POST",
        body: JSON.stringify({
          posts: [{ slug: "a", title: "A", excerpt: "e", content: "c" }],
          mode: "replace",
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(postsUseCases.importPosts).not.toHaveBeenCalled();
    });

    it.each(["skip", "overwrite"] as const)("依 %s 模式匯入文章", async (mode) => {
      (requirePermission as any).mockResolvedValue(null);
      (postsUseCases.importPosts as any).mockResolvedValue({
        created: mode === "skip" ? 1 : 0,
        updated: mode === "overwrite" ? 1 : 0,
        skipped: 0,
        errors: [], publicationChanges: [],
      });

      const req = new Request("http://localhost/api/posts/import", { headers: { origin: "http://localhost" },
        method: "POST",
        body: JSON.stringify({
          posts: [{ slug: "p1", title: "t1", excerpt: "e1", content: "c1" }],
          mode,
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(postsUseCases.importPosts).toHaveBeenCalledWith(
        expect.objectContaining({ mode })
      );
    });

    it.each(["null", "3", "[]"])("內容是 JSON 但不是匯入格式（%s）時回 400", async (body) => {
      (requirePermission as any).mockResolvedValue(null);

      const res = await POST(new Request("http://localhost/api/posts/import", { headers: { origin: "http://localhost" }, method: "POST", body }));

      expect(res.status).toBe(400);
    });

    it("寫入過程出錯時回 500 並記錄原因，不誤報成 JSON 格式錯誤", async () => {
      (requirePermission as any).mockResolvedValue(null);
      (postsUseCases.importPosts as any).mockRejectedValue(new Error("db unavailable"));

      const res = await POST(
        new Request("http://localhost/api/posts/import", { headers: { origin: "http://localhost" },
          method: "POST",
          body: JSON.stringify({ posts: [{ slug: "p1", title: "t1", excerpt: "e1", content: "c1" }] }),
        })
      );

      expect(res.status).toBe(500);
      expect((await res.json()).message).not.toContain("JSON");
      expect(logger.error).toHaveBeenCalledWith("admin.posts.import_failed", { code: "Error" });
    });
  });
});

describe("Search API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET /api/search", () => {
    it("returns an empty bounded result for an empty query without querying", async () => {
      (discoveryQueries.searchPublicPosts as any).mockResolvedValue({ kind: "empty-query", query: "" });
      const req = new NextRequest("http://localhost/api/search?q=");
      await GET(req);

      expect(jsonOk).toHaveBeenCalledWith({ items: [], total: 0, page: 1, pageSize: 10 });
    });

    it("wires the search to discoveryQueries.searchPublicPosts, passing the page, and returns the bounded envelope", async () => {
      (discoveryQueries.searchPublicPosts as any).mockResolvedValue({
        kind: "results",
        query: "test",
        page: 2,
        pageSize: 10,
        total: 21,
        items: [{ slug: "test", title: "Test Post", excerpt: "Excerpt", coverImage: null, publishedAt: null, category: "Tech" }],
      });

      const req = new NextRequest("http://localhost/api/search?q=test&page=2");
      await GET(req);

      expect(discoveryQueries.searchPublicPosts).toHaveBeenCalledWith({ query: "test", page: 2 });
      expect(jsonOk).toHaveBeenCalledWith({
        items: [{ slug: "test", title: "Test Post", excerpt: "Excerpt", coverImage: null, publishedAt: null, category: "Tech" }],
        total: 21,
        page: 2,
        pageSize: 10,
      });
    });

    it.each([
      ["未提供", ""],
      ["2junk", "&page=2junk"],
      ["2.9", "&page=2.9"],
      ["1e2", "&page=1e2"],
    ])(
      "頁碼無效或未提供（%s）時退回第 1 頁",
      async (_label, suffix) => {
        (discoveryQueries.searchPublicPosts as any).mockResolvedValue({
          kind: "results",
          query: "test",
          page: 1,
          pageSize: 10,
          total: 0,
          items: [],
        });

        const req = new NextRequest(`http://localhost/api/search?q=test${suffix}`);
        await GET(req);

        expect(discoveryQueries.searchPublicPosts).toHaveBeenCalledWith({ query: "test", page: 1 });
      }
    );

    it("returns a generic 503 error (not a fake empty result) when the discovery query is temporarily unavailable", async () => {
      // 呼叫端必須能區分「沒有結果」與「服務故障」；錯誤不得偽裝成 200 空結果
      (discoveryQueries.searchPublicPosts as any).mockResolvedValue({ kind: "error", query: "test" });
      const req = new NextRequest("http://localhost/api/search?q=test");
      const res = await GET(req);

      expect(jsonOk).not.toHaveBeenCalled();
      expect(jsonError).toHaveBeenCalledWith("搜尋服務暫時無法使用，請稍後再試", 503);
      expect(res.status).toBe(503);
    });
  });
});
