import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import BlogPage, { generateMetadata } from "@/app/(frontend)/blog/page";
import { postsQueries } from "@/lib/server-queries";

// Mock dependencies
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    listActiveCategories: vi.fn(),
    listActiveTags: vi.fn(),
    listPublishedPostsPaginated: vi.fn(),
  },
}));

vi.mock("@/lib/server/storefront", () => ({ getActiveLayout: async () => ({ layout: "CLASSIC" }) }));

// Mock Link
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}));

// Mock components
vi.mock("@/components/post-card", () => ({
  PostCard: ({ post }: any) => <div data-testid="post-card">{post.title}</div>,
}));

vi.mock("@/components/newsletter-form", () => ({
  NewsletterForm: () => <div>NewsletterForm</div>,
}));

vi.mock("@/components/pagination", () => ({
  Pagination: ({ queryParams }: any) => <div data-testid="pagination">{JSON.stringify(queryParams)}</div>,
}));

vi.mock("@/lib/frontend/public-settings", () => ({ readPublicSettings: vi.fn(async () => null) }));

const mockCategories = [{ id: "1", name: "Tech", slug: "tech" }];
const mockTags = [{ id: "1", name: "React", slug: "react" }];
const mockPaginatedResult = {
  data: [
    { 
      slug: "post-1", 
      title: "Post One", 
      publishedAt: new Date(), 
      categories: [{name: "Tech"}], 
      tags: ["React"],
      author: { name: "Author" }
    }
  ],
  pagination: {
    total: 10,
    page: 1,
    pageSize: 10,
    totalPages: 1,
  },
};

describe("Blog Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (postsQueries.listActiveCategories as any).mockResolvedValue(mockCategories);
    (postsQueries.listActiveTags as any).mockResolvedValue(mockTags);
    (postsQueries.listPublishedPostsPaginated as any).mockResolvedValue(mockPaginatedResult);
  });

  it("renders blog page content", async () => {
    const ui = await BlogPage({ searchParams: Promise.resolve({}) });
    render(ui);

    expect(screen.getByText("部落格：策略 × 設計 × 社群")).toBeInTheDocument();
    expect(screen.getByText("Tech")).toBeInTheDocument(); // Category filter
    expect(screen.getByText("#React")).toBeInTheDocument(); // Tag filter
    expect(screen.getByText("Post One")).toBeInTheDocument();
  });

  it("handles pagination and filters", async () => {
    const searchParams = Promise.resolve({ page: "2", category: "tech" });
    const ui = await BlogPage({ searchParams });
    render(ui);

    expect(postsQueries.listPublishedPostsPaginated).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 2,
        categorySlug: "tech",
      })
    );
  });

  it("renders empty state", async () => {
    (postsQueries.listPublishedPostsPaginated as any).mockResolvedValue({
      data: [],
      pagination: { total: 0, page: 1, pageSize: 10, totalPages: 0 },
    });

    const ui = await BlogPage({ searchParams: Promise.resolve({}) });
    render(ui);

    expect(screen.getByText("找不到符合的文章，換個分類或標籤試試。")).toBeInTheDocument();
  });

  describe("沒有公開文章的分類", () => {
    const empty = { id: "2", name: "尚無文章", slug: "empty" };
    const params = { searchParams: Promise.resolve({ category: "empty" }) };

    beforeEach(() => {
      vi.mocked(postsQueries.listActiveCategories).mockImplementation(async (filter) =>
        (filter?.withPublicPosts ? mockCategories : [...mockCategories, empty]) as never);
    });

    it("不列在分類篩選，也不計入分類數", async () => {
      render(await BlogPage({ searchParams: Promise.resolve({}) }));
      expect(screen.getByRole("link", { name: "Tech" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "尚無文章" })).toBeNull();
      expect(screen.getByText("分類").previousElementSibling).toHaveTextContent("1");
    });

    it("以網址開啟時維持空狀態、清除篩選與 canonical", async () => {
      vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue({
        data: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 },
      } as never);
      render(await BlogPage(params));
      expect(postsQueries.listPublishedPostsPaginated).toHaveBeenCalledWith(expect.objectContaining({ categorySlug: "empty" }));
      expect(screen.getByRole("link", { name: "清除篩選" })).toHaveAttribute("href", "/blog");
      expect((await generateMetadata(params)).alternates?.canonical).toBe("/blog?category=empty");
      // 目前分類仍列出並呈選取狀態，分類數不因此改變
      expect(screen.getByRole("link", { name: "尚無文章" })).toHaveAttribute("aria-current", "true");
      expect(screen.getByText("分類").previousElementSibling).toHaveTextContent("1");
    });
  });

  describe("分類名稱與 slug 不同", () => {
    const show = async (params: Record<string, string>) => render(await BlogPage({ searchParams: Promise.resolve(params) }));

    beforeEach(() => {
      vi.mocked(postsQueries.listActiveCategories).mockResolvedValue([
        { id: "1", name: "內容策略", slug: "strategy" }, { id: "2", name: "strategy", slug: "other" },
      ] as never);
      vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue({
        ...mockPaginatedResult, pagination: { ...mockPaginatedResult.pagination, totalPages: 2 },
      } as never);
    });

    it("連結以 slug 組成", async () => {
      await show({});
      expect(screen.getByRole("link", { name: "內容策略" })).toHaveAttribute("href", "/blog?category=strategy");
    });

    it.each([["slug（優先於同名分類）", "strategy"], ["舊網址的名稱", "內容策略"]])("以%s開啟時列出該分類並標示選取", async (_name, category) => {
      await show({ category });
      expect(postsQueries.listPublishedPostsPaginated).toHaveBeenCalledWith(expect.objectContaining({ categorySlug: "strategy" }));
      expect(screen.getByRole("link", { name: "內容策略" })).toHaveAttribute("aria-current", "true");
      expect(screen.getByRole("link", { name: "strategy" })).not.toHaveAttribute("aria-current");
      expect(screen.getByTestId("pagination")).toHaveTextContent('{"category":"strategy"}');
    });

    it("不存在的分類顯示說明與清除連結，不查詢文章", async () => {
      await show({ category: "已停用" });
      expect(postsQueries.listPublishedPostsPaginated).not.toHaveBeenCalled();
      expect(screen.getByText(/找不到符合的文章/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "清除篩選" })).toHaveAttribute("href", "/blog");
    });

    it.each([
      [{}, "/blog"],
      [{ category: "內容策略" }, "/blog?category=strategy"],
      [{ category: "strategy", tag: "a&b", page: "2" }, "/blog?category=strategy&tag=a%26b&page=2"],
      [{ category: "已停用" }, undefined],
    ])("%j 的 canonical 為 %s", async (params, canonical) => {
      const metadata = await generateMetadata({ searchParams: Promise.resolve(params) });
      expect(metadata.alternates?.canonical).toBe(canonical);
    });
  });
});
