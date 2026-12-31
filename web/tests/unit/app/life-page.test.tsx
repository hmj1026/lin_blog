import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LifePage, { generateMetadata as lifeMetadata } from "@/app/(frontend)/life/page";
import LifeCategoryPage, { generateMetadata as categoryMetadata } from "@/app/(frontend)/life/[category]/page";
import { postsQueries } from "@/lib/server-queries";

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listActiveCategories: vi.fn(), getCategoryBySlug: vi.fn(), listPublishedPostsPaginated: vi.fn() },
}));
vi.mock("@/lib/frontend/public-settings", () => ({ readPublicSettings: vi.fn(async () => null) }));
vi.mock("@/lib/server/storefront", () => ({ getActiveLayout: async () => ({ layout: "CLASSIC" }) }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/components/post-card", () => ({ PostCard: ({ post }: any) => <div>{post.title}</div> }));
vi.mock("@/components/pagination", () => ({
  Pagination: ({ currentPage, baseUrl }: any) => <nav aria-label="分頁">{`${baseUrl} 第 ${currentPage} 頁`}</nav>,
}));

const travel = { id: "1", name: "旅行", slug: "旅行", purpose: "LIFE" };
const post = { slug: "a", title: "日常一則", categories: [travel], tags: [], publishedAt: new Date(), createdAt: new Date() };

/** 讓查詢回傳指定的文章與總頁數。 */
function found(data: unknown[], totalPages = 1, page = 1) {
  vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue({
    data, pagination: { page, pageSize: 10, total: data.length, totalPages },
  } as never);
}
const search = (page?: string) => ({ searchParams: Promise.resolve(page ? { page } : {}) });
const inCategory = (category: string, page?: string) => ({ params: Promise.resolve({ category: encodeURIComponent(category) }), ...search(page) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(postsQueries.listActiveCategories).mockResolvedValue([travel] as never);
  vi.mocked(postsQueries.getCategoryBySlug).mockResolvedValue(travel as never);
  found([post]);
});

describe("/life", () => {
  it("只查詢生活文章，列出生活分類並標示目前位置", async () => {
    render(await LifePage(search()));
    // 只列有公開文章的生活分類
    expect(postsQueries.listActiveCategories).toHaveBeenCalledWith({ purpose: "LIFE", withPublicPosts: true });
    expect(postsQueries.listPublishedPostsPaginated).toHaveBeenCalledWith({ page: 1, pageSize: 10, purpose: "LIFE" });
    expect(screen.getByText("日常一則")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "全部" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "旅行" })).toHaveAttribute("href", `/life/${encodeURIComponent("旅行")}`);
  });

  it("分類頁只列該分類並標示目前分類", async () => {
    render(await LifeCategoryPage(inCategory("旅行")));
    expect(postsQueries.getCategoryBySlug).toHaveBeenCalledWith("旅行");
    expect(postsQueries.listPublishedPostsPaginated).toHaveBeenCalledWith({ page: 1, pageSize: 10, purpose: "LIFE", categorySlug: "旅行" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("旅行");
    expect(screen.getByRole("link", { name: "旅行" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "全部" })).not.toHaveAttribute("aria-current");
  });

  it("沒有公開文章的目前分類仍列在篩選中並呈選取狀態", async () => {
    vi.mocked(postsQueries.listActiveCategories).mockResolvedValue([]);
    found([], 0);
    render(await LifeCategoryPage(inCategory("旅行")));
    expect(screen.getByRole("link", { name: "旅行" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "全部" })).not.toHaveAttribute("aria-current");
  });

  it("分頁沿用網址參數", async () => {
    found([post], 3, 2);
    render(await LifePage(search("2")));
    expect(postsQueries.listPublishedPostsPaginated).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
    expect(screen.getByRole("navigation", { name: "分頁" })).toHaveTextContent("/life 第 2 頁");
  });

  it("超出頁碼時 canonical 使用實際顯示的頁碼", async () => {
    found([post], 3, 3);
    expect((await lifeMetadata(search("99"))).alternates?.canonical).toBe("/life?page=3");
    found([post], 1, 1);
    expect((await lifeMetadata(search("99"))).alternates?.canonical).toBe("/life");
  });

  it("沒有生活文章時說明內容整理中，並要求不要收錄", async () => {
    found([], 0);
    render(await LifePage(search()));
    expect(screen.getByText(/內容整理中/)).toBeInTheDocument();
    expect((await lifeMetadata(search())).robots).toEqual({ index: false });
  });

  it.each([
    ["總覽", () => lifeMetadata(search()), "生活文章", "/life"],
    ["總覽第二頁", () => { found([post], 2, 2); return lifeMetadata(search("2")); }, "生活文章", "/life?page=2"],
    ["分類", () => categoryMetadata(inCategory("旅行")), "旅行｜生活文章", `/life/${encodeURIComponent("旅行")}`],
  ])("%s的標題與 canonical", async (_name, metadata, title, canonical) => {
    const result = await metadata();
    expect(result).toMatchObject({ title, alternates: { canonical } });
    expect(result.description).toBeTruthy();
    expect(result.robots).toBeUndefined();
  });

  it.each([
    ["不存在", null],
    ["已隱藏", { ...travel, purpose: "HIDDEN" }],
    ["屬於專業用途", { ...travel, purpose: "PROFESSIONAL" }],
  ])("分類%s時回應 404", async (_name, category) => {
    vi.mocked(postsQueries.getCategoryBySlug).mockResolvedValue(category as never);
    await expect(LifeCategoryPage(inCategory("旅行"))).rejects.toThrow("NOT_FOUND");
    await expect(categoryMetadata(inCategory("旅行"))).rejects.toThrow("NOT_FOUND");
  });
});
