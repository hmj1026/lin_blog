import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST } from "@/app/api/posts/route";
import { postsQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { requirePermission } from "@/lib/api-utils";
import { NextResponse } from "next/server";
import { Request } from "./helpers/same-origin-request";

// Mock dependencies
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    listPublishedPosts: vi.fn(),
  },
}));

vi.mock("@/modules/posts", async () => ({
  isVisibleCategory: (await import("@/modules/posts/domain/category-purpose")).isVisibleCategory,
  postsUseCases: {
    suggestSlug: vi.fn(),
    createPost: vi.fn(),
  },
}));

vi.mock("@/lib/api-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-utils")>();
  return {
    ...actual,
    requirePermission: vi.fn(),
  };
});

describe("API: /api/posts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requirePermission).mockReset();
  });

  describe("代稱建議", () => {
    async function query(title: unknown) {
      const { POST } = await import("@/app/api/posts/slug-suggestion/route");
      return POST(new Request("http://localhost/api/posts/slug-suggestion", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }),
      }));
    }

    it("未授權不能查詢", async () => {
      vi.mocked(requirePermission).mockResolvedValueOnce(NextResponse.json({ success: false as const, message: "禁止存取" }, { status: 403 }));
      expect((await query("A")).status).toBe(403);
      expect(requirePermission).toHaveBeenCalledWith("posts:write");
      expect(postsUseCases.suggestSlug).not.toHaveBeenCalled();
    });

    it.each([undefined, " ", 123, null])("拒絕缺漏、空白或型別不符的標題（第 %# 筆）", async search => {
      vi.mocked(requirePermission).mockResolvedValueOnce(null);
      expect((await query(search)).status).toBe(400);
    });

    it.each(["A", "長".repeat(301)])("回傳建議代稱（第 %# 筆）", async title => {
      vi.mocked(requirePermission).mockResolvedValueOnce(null);
      vi.mocked(postsUseCases.suggestSlug).mockResolvedValueOnce("a-2");
      expect(await (await query(title)).json()).toMatchObject({ data: { slug: "a-2" } });
      expect(postsUseCases.suggestSlug).toHaveBeenCalledWith(title);
    });
  });

  describe("GET", () => {
    it("returns published posts", async () => {
      const post = { id: "1", title: "Test" };
      const categories = [{ name: "公開", purpose: "PROFESSIONAL" }, { name: "隱藏", purpose: "HIDDEN" }];
      (postsQueries.listPublishedPosts as any).mockResolvedValue([{ ...post, categories, author: { name: "私人帳號", email: "a@example.com" }, authorId: "u1" }]);

      const response = await GET();
      const json = await response.json();

      expect(response.status).toBe(200);
      expect(json.data).toEqual([{ ...post, categories: [categories[0]] }]);
      expect(postsQueries.listPublishedPosts).toHaveBeenCalled();
    });
  });

  describe("POST", () => {
    it("creates a post when authorized and valid", async () => {
      (requirePermission as any).mockResolvedValue(null); // Authorized
      (postsUseCases.createPost as any).mockResolvedValue({ id: "1", changes: [] });

      const request = new Request("http://localhost/api/posts", {
        method: "POST",
        body: JSON.stringify({
          title: "New Post",
          content: "Content",
          slug: "new-post",
          excerpt: "Summary",
        }),
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(201);
      expect(json.data.id).toBe("1");
    });

    it("passes showRawHtmlToc through to createPost when provided", async () => {
      (requirePermission as any).mockResolvedValue(null);
      (postsUseCases.createPost as any).mockResolvedValue({ id: "1", changes: [] });

      const request = new Request("http://localhost/api/posts", {
        method: "POST",
        body: JSON.stringify({
          title: "New Post",
          content: "Content",
          slug: "new-post",
          excerpt: "Summary",
          showRawHtmlToc: true,
        }),
      });

      await POST(request);

      expect(postsUseCases.createPost).toHaveBeenCalledWith(
        expect.objectContaining({ showRawHtmlToc: true })
      );
    });

    it("returns error when unauthorized", async () => {
      const errorResponse = NextResponse.json({ message: "Forbidden" }, { status: 403 });
      (requirePermission as any).mockResolvedValue(errorResponse);

      const request = new Request("http://localhost/api/posts", {
        method: "POST",
        body: JSON.stringify({ title: "New Post" }),
      });

      const response = await POST(request);
      
      expect(response.status).toBe(403);
      expect(postsUseCases.createPost).not.toHaveBeenCalled();
    });

    it("returns 400 when input is invalid", async () => {
      (requirePermission as any).mockResolvedValue(null);

      const request = new Request("http://localhost/api/posts", {
        method: "POST",
        body: JSON.stringify({}), // Missing required fields
      });

      const response = await POST(request);
      const json = await response.json();

      expect(response.status).toBe(400);
      expect(json.success).toBe(false);
    });
  });
});
