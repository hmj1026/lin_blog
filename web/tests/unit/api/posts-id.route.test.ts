import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn().mockResolvedValue(true) }));
import { GET, PUT, PATCH, DELETE } from "@/app/api/posts/[id]/route";
import { postsQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { requirePermission } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { NextRequest } from "./helpers/same-origin-request";

vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    getPostById: vi.fn(),
  },
}));

vi.mock("@/modules/posts", async () => ({
  isVisibleCategory: (await import("@/modules/posts/domain/category-purpose")).isVisibleCategory,
  isReadablePost: (await import("@/modules/posts/domain/rules")).isReadablePost,
  postsUseCases: {
    updatePostWithVersion: vi.fn(),
    setPostFeatured: vi.fn(),
    removePost: vi.fn(),
    restorePost: vi.fn(),
  },
}));

vi.mock("@/lib/api-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-utils")>();
  return {
    ...actual,
    requirePermission: vi.fn(),
  };
});

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(),
}));

describe("API: /api/posts/[id]", () => {
  const context = { params: Promise.resolve({ id: "post-1" }) };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET", () => {
    const draft = {
      id: "post-1", slug: "s", title: "T", excerpt: "e", content: "c", coverImage: null,
      readingTime: null, featured: false, status: "DRAFT", publishedAt: null, seoTitle: null,
      seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(),
      author: { id: "u1", name: "A", email: "a@x.com", password: "$2b$hash", deletedAt: null },
      categories: [], tags: [],
    };
    const scheduled = { ...draft, status: "SCHEDULED" };
    const published = { ...draft, status: "PUBLISHED" };

    it("anon reads DRAFT -> 404", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(draft);
      (requirePermission as any).mockResolvedValue(new Response(null, { status: 403 }));
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      expect(res.status).toBe(404);
    });

    it("anon reads SCHEDULED -> 404", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(scheduled);
      (requirePermission as any).mockResolvedValue(new Response(null, { status: 403 }));
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      expect(res.status).toBe(404);
    });

    it("authed without permission reads DRAFT -> 404", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(draft);
      (requirePermission as any).mockResolvedValue(new Response(null, { status: 403 }));
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      expect(res.status).toBe(404);
    });

    it("authed with permission reads DRAFT -> 200", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(draft);
      (requirePermission as any).mockResolvedValue(null);
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.data.title).toBe("T");
    });

    it("anyone reads PUBLISHED -> 200", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(published);
      (requirePermission as any).mockResolvedValue(new Response(null, { status: 401 }));
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.data.title).toBe("T");
    });

    const categories = [
      { id: "c1", slug: "work", name: "公開", purpose: "PROFESSIONAL" },
      { id: "c2", slug: "secret", name: "隱藏", purpose: "HIDDEN" },
    ];

    it.each([
      ["沒有 posts:write 時不回傳隱藏分類", new Response(null, { status: 403 }), ["c1"]],
      ["有 posts:write 時回傳完整分類，儲存時不掉分類", null, ["c1", "c2"]],
    ])("%s", async (_name, denied, ids) => {
      (postsQueries.getPostById as any).mockResolvedValue({ ...published, categories });
      (requirePermission as any).mockResolvedValue(denied);
      const res = await GET(new NextRequest("http://localhost/api/posts/post-1"), context);
      expect((await res.json()).data.categories.map((category: { id: string }) => category.id)).toEqual(ids);
      expect(requirePermission).toHaveBeenCalledWith("posts:write");
    });

    it("PUBLISHED response omits author credentials", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(published);
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      const json = await res.json();
      expect(json.data).not.toHaveProperty("author");
      expect(json.data.author?.password).toBeUndefined();
      expect(json.data.author?.email).toBeUndefined();
    });

    it("returns 404 if not found", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(null);
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      const json = await res.json();
      expect(res.status).toBe(404);
    });

    it("returns showRawHtmlToc when present on the record", async () => {
      (postsQueries.getPostById as any).mockResolvedValue({ ...published, showRawHtmlToc: true });
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      const json = await res.json();
      expect(json.data.showRawHtmlToc).toBe(true);
    });

    it("defaults showRawHtmlToc to false when missing on the record", async () => {
      (postsQueries.getPostById as any).mockResolvedValue(published);
      const req = new NextRequest("http://localhost/api/posts/post-1");
      const res = await GET(req, context);
      const json = await res.json();
      expect(json.data.showRawHtmlToc).toBe(false);
    });
  });

  describe("PUT", () => {
    it("returns auth error", async () => {
      (requirePermission as any).mockResolvedValue(new Response("Forbidden", { status: 403 }));
      const req = new NextRequest("http://localhost", { method: "PUT" });
      const res = await PUT(req, context);
      expect(res.status).toBe(403);
    });

    it("updates post with version", async () => {
      (requirePermission as any).mockResolvedValue(null);
      (getSession as any).mockResolvedValue({ user: { id: "user-1" } });
      (postsUseCases.updatePostWithVersion as any).mockResolvedValue({ ok: true, id: "post-1", updatedAt: new Date(), changes: [] });

      const payload = { 
        slug: "slug", title: "Title", content: "Content", excerpt: "Excerpt", status: "PUBLISHED",
        readingTime: "5 min", publishedAt: new Date().toISOString()
      };
      
      const req = new NextRequest("http://localhost", { 
        method: "PUT",
        body: JSON.stringify(payload)
      });
      
      const res = await PUT(req, context);
      expect(res.status).toBe(200);
      expect(postsUseCases.updatePostWithVersion).toHaveBeenCalledWith("post-1", expect.anything(), "user-1");
    });

    it("passes showRawHtmlToc through to updatePostWithVersion", async () => {
      (requirePermission as any).mockResolvedValue(null);
      (getSession as any).mockResolvedValue({ user: { id: "user-1" } });
      (postsUseCases.updatePostWithVersion as any).mockResolvedValue({ ok: true, id: "post-1", updatedAt: new Date(), changes: [] });

      const payload = {
        slug: "slug", title: "Title", content: "Content", excerpt: "Excerpt", status: "PUBLISHED",
        readingTime: "5 min", publishedAt: new Date().toISOString(),
        showRawHtmlToc: true,
      };

      const req = new NextRequest("http://localhost", {
        method: "PUT",
        body: JSON.stringify(payload)
      });

      await PUT(req, context);

      expect(postsUseCases.updatePostWithVersion).toHaveBeenCalledWith(
        "post-1",
        expect.objectContaining({ showRawHtmlToc: true }),
        "user-1"
      );
    });

    it("returns validation error", async () => {
      (requirePermission as any).mockResolvedValue(null);
      const req = new NextRequest("http://localhost", {
        method: "PUT",
        body: JSON.stringify({}) // Invalid
      });
      const res = await PUT(req, context);
      expect(res.status).toBe(400);
    });

    it("returns 409 when the update conflicts with a concurrent edit", async () => {
      (requirePermission as any).mockResolvedValue(null);
      (getSession as any).mockResolvedValue({ user: { id: "user-1" } });
      (postsUseCases.updatePostWithVersion as any).mockResolvedValue({ ok: false, reason: "conflict" });

      const payload = {
        slug: "slug", title: "Title", content: "Content", excerpt: "Excerpt", status: "PUBLISHED",
        readingTime: "5 min", publishedAt: new Date().toISOString(),
      };
      const req = new NextRequest("http://localhost", { method: "PUT", body: JSON.stringify(payload) });
      const res = await PUT(req, context);
      expect(res.status).toBe(409);
    });

    it("returns 404 when the post to update no longer exists", async () => {
      (requirePermission as any).mockResolvedValue(null);
      (getSession as any).mockResolvedValue({ user: { id: "user-1" } });
      (postsUseCases.updatePostWithVersion as any).mockResolvedValue({ ok: false, reason: "not-found" });

      const payload = {
        slug: "slug", title: "Title", content: "Content", excerpt: "Excerpt", status: "PUBLISHED",
        readingTime: "5 min", publishedAt: new Date().toISOString(),
      };
      const req = new NextRequest("http://localhost", { method: "PUT", body: JSON.stringify(payload) });
      const res = await PUT(req, context);
      expect(res.status).toBe(404);
    });
  });

  describe("PATCH", () => {
    it("restores a soft-deleted post", async () => {
      (requirePermission as any).mockResolvedValue(null);

      const req = new NextRequest("http://localhost", {
        method: "PATCH",
        body: JSON.stringify({ restore: true }),
      });

      const res = await PATCH(req, context);
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.restored).toBe(true);
      expect(postsUseCases.restorePost).toHaveBeenCalledWith("post-1");
    });

    it.each([true, false])("只送出文章識別碼與精選狀態 %s", async (featured) => {
      vi.mocked(requirePermission).mockResolvedValue(null);
      vi.mocked(postsUseCases.setPostFeatured).mockResolvedValue({ affectsPublic: true });
      const req = new NextRequest("http://localhost", {
        method: "PATCH",
        body: JSON.stringify({ featured, title: "忽略其他欄位" }),
      });

      const res = await PATCH(req, context);
      expect(res.status).toBe(200);
      expect((await res.json()).data).toEqual({ ok: true, featured });
      expect(postsUseCases.setPostFeatured).toHaveBeenCalledWith("post-1", featured);
      expect(postsQueries.getPostById).not.toHaveBeenCalled();
    });

    it("文章不存在或已刪除時回傳 404", async () => {
      vi.mocked(requirePermission).mockResolvedValue(null);
      vi.mocked(postsUseCases.setPostFeatured).mockResolvedValue(null);
      const req = new NextRequest("http://localhost", { method: "PATCH", body: JSON.stringify({ featured: true }) });
      const res = await PATCH(req, context);
      expect(res.status).toBe(404);
      expect((await res.json()).message).toBe("文章不存在");
    });

    it.each([{ unknown: 123 }, { featured: "true" }])("不支援的局部更新 %j 回傳 400", async (body) => {
      vi.mocked(requirePermission).mockResolvedValue(null);
      const req = new NextRequest("http://localhost", { method: "PATCH", body: JSON.stringify(body) });
      const res = await PATCH(req, context);
      expect(res.status).toBe(400);
      expect((await res.json()).message).toBe("不支援的更新操作");
      expect(postsUseCases.setPostFeatured).not.toHaveBeenCalled();
    });
  });

  describe("DELETE", () => {
    it("removes post", async () => {
      (requirePermission as any).mockResolvedValue(null);
      
      const req = new NextRequest("http://localhost", { method: "DELETE" });
      const res = await DELETE(req, context);
      
      expect(res.status).toBe(200);
      expect(postsUseCases.removePost).toHaveBeenCalledWith("post-1");
    });
  });
});
