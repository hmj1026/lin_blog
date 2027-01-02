import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listFormerSlugs, loadSlugRedirectSources } = vi.hoisted(() => ({
  listFormerSlugs: vi.fn(),
  loadSlugRedirectSources: vi.fn(),
}));
vi.mock("@/modules/tools/infrastructure/prisma/tool-queries.prisma", () => ({ toolQueriesPrisma: { listFormerSlugs } }));
vi.mock("@/modules/posts", () => ({
  loadSlugRedirectSources,
  buildSlugRedirects: vi.fn(() => ({ post: new Map([["old", "/blog/new"]]) })),
  toRedirectLookup: vi.fn(() => ({ section: "post", key: "old" })),
  resolveSlugRedirect: vi.fn((table) => table.post.get("old")),
}));
import { redirectRenamedSlug } from "@/lib/server/slug-redirect";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";

describe("工具轉址", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateSlugRedirects();
  });
  it("保留查詢參數並停用瀏覽器快取", async () => {
    listFormerSlugs.mockResolvedValue([{ slug: "old", tool: { slug: "new" } }]);
    const response = await redirectRenamedSlug(new NextRequest("https://example.com/tools/old?x=1"));
    expect(response?.headers.get("location")).toBe("https://example.com/tools/new?x=1");
    expect(response?.headers.get("cache-control")).toBe("no-store");
  });
  it("工具查詢失敗不影響文章轉址", async () => {
    listFormerSlugs.mockRejectedValue(new Error("failed"));
    loadSlugRedirectSources.mockResolvedValue({});
    await redirectRenamedSlug(new NextRequest("https://example.com/tools/old"));
    const response = await redirectRenamedSlug(new NextRequest("https://example.com/blog/old"));
    expect(response?.headers.get("location")).toBe("https://example.com/blog/new");
  });
  it("文章查詢失敗不影響工具轉址", async () => {
    loadSlugRedirectSources.mockRejectedValue(new Error("failed"));
    listFormerSlugs.mockResolvedValue([{ slug: "old", tool: { slug: "new" } }]);
    await redirectRenamedSlug(new NextRequest("https://example.com/blog/old"));
    const response = await redirectRenamedSlug(new NextRequest("https://example.com/tools/old"));
    expect(response?.headers.get("location")).toBe("https://example.com/tools/new");
  });
});
