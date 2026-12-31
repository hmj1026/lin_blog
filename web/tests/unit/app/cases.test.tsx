import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { casePath, contentPath } from "@/lib/utils/url";
import { normalizeAdminPostListQuery } from "@/modules/posts/application/admin-post-list-query";
import { SearchResultCard } from "@/components/discovery/search-result-card";
import CasesPage, { generateMetadata } from "@/app/(frontend)/cases/page";

const state = vi.hoisted(() => ({
  showCases: true,
  cases: [] as unknown[],
  totalPages: 1,
  list: vi.fn(),
}));

vi.mock("@/lib/server/storefront", () => ({ getActiveLayout: async () => ({ layout: "CLASSIC" }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("找不到"); } }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    listPublishedPostsPaginated: async (params: { page: number }) => {
      state.list(params);
      return { data: state.cases, pagination: { page: params.page, pageSize: 10, total: state.cases.length, totalPages: state.totalPages } };
    },
    listPublicIndustries: async () => [{ name: "醫療服務", slug: "medical" }, { name: "旅遊服務", slug: "travel" }],
  },
  siteSettingsQueries: { getDefault: async () => ({ showCases: state.showCases }) },
}));

const demo = {
  type: "CASE", slug: "demo", title: "案例標題", excerpt: "案例摘要", coverImage: null, seoTitle: null, seoDescription: null,
  ogImage: null, readingTime: null, featured: false, publishedAt: null, createdAt: new Date(), categories: [], tags: [{ name: "社群策略" }], author: null,
  caseInfo: {
    industry: { name: "醫療服務", slug: "medical" },
    metrics: [{ name: "觸及", value: "+804", period: "2026 上半年", basis: "平台後台" }],
    brandName: null,
    cover: null as { image: string; alt: string } | null,
  },
};
const open = (query: Record<string, string | string[]> = {}) => ({ searchParams: Promise.resolve(query) });
const show = async (query?: Record<string, string>) => render(await CasesPage(open(query)));

beforeEach(() => {
  state.showCases = true;
  state.cases = [demo];
  state.totalPages = 1;
  state.list.mockClear();
});

it("依類型建立編碼後的網址", () => {
  expect(casePath("甲")).toBe("/cases/%E7%94%B2");
  expect(contentPath("甲", "CASE")).toBe(casePath("甲"));
  expect(contentPath("甲", "ARTICLE")).toBe("/blog/%E7%94%B2");
});

it("後台只接受合法且單一的類型", () => {
  expect(normalizeAdminPostListQuery({ type: "CASE" }).type).toBe("CASE");
  expect(normalizeAdminPostListQuery({ type: "其他" }).type).toBeUndefined();
  expect(normalizeAdminPostListQuery({ type: ["ARTICLE", "CASE"] }).type).toBeUndefined();
});

it("沒有案例時顯示整理中說明，並要求不收錄", async () => {
  state.cases = [];

  await show();

  expect(screen.getByRole("heading", { level: 1, name: "實戰案例" })).toBeVisible();
  expect(screen.getByText(/案例整理中/)).toBeVisible();
  expect(screen.queryByRole("navigation", { name: "依產業篩選" })).toBeNull();
  expect((await generateMetadata(open())).robots).toMatchObject({ index: false });
});

it("案例頁關閉時回應 404", async () => {
  state.showCases = false;

  await expect(CasesPage(open())).rejects.toThrow("找不到");
});

it("卡片顯示產業與公開指標的名稱與數值，不顯示期間與口徑", async () => {
  await show();

  const card = screen.getByRole("link", { name: /案例標題/ });
  expect(card).toHaveAttribute("href", "/cases/demo");
  expect(card).toHaveTextContent("醫療服務");
  expect(card).toHaveTextContent("+804");
  expect(card).toHaveTextContent("觸及");
  expect(card).not.toHaveTextContent("平台後台");
  expect(card).not.toHaveTextContent("2026 上半年");
});

it("沒有公開指標時不顯示指標區", async () => {
  state.cases = [{ ...demo, caseInfo: { ...demo.caseInfo, metrics: [] } }];

  await show();

  expect(screen.queryByRole("list", { name: "成果指標" })).toBeNull();
});

describe("產業篩選", () => {
  it("標示目前選項，分頁保留篩選，canonical 指向 /cases", async () => {
    state.totalPages = 2;

    await show({ industry: "medical" });

    const filter = screen.getByRole("navigation", { name: "依產業篩選" });
    expect(within(filter).getByRole("link", { name: "醫療服務" })).toHaveAttribute("aria-current", "true");
    expect(within(filter).getByRole("link", { name: "旅遊服務" })).toHaveAttribute("href", "/cases?industry=travel");
    expect(screen.getByRole("link", { name: "2" }).getAttribute("href")).toContain("industry=medical");
    expect(state.list).toHaveBeenLastCalledWith(expect.objectContaining({ industrySlug: "medical", type: "CASE" }));
    const metadata = await generateMetadata(open({ industry: "medical" }));
    expect(metadata.alternates?.canonical).toBe("/cases");
    expect(metadata.robots).toBeUndefined();
  });

  it.each([["不存在的產業", "nope"], ["過長的值", "a".repeat(500)], ["重複參數", ["medical", "travel"]]])(
    "%s視為未篩選", async (_name, industry) => {
      render(await CasesPage(open({ industry })));

      expect(state.list).toHaveBeenLastCalledWith(expect.objectContaining({ industrySlug: undefined }));
      expect(screen.getByRole("link", { name: "全部" })).toHaveAttribute("aria-current", "true");
    });

  it("未篩選的後續頁面有自己的 canonical", async () => {
    expect((await generateMetadata(open({ page: "2" }))).alternates?.canonical).toBe("/cases?page=2");
  });
});

it("搜尋卡片標示案例並連到案例頁", () => {
  render(<SearchResultCard post={{ type: "CASE", slug: "demo", title: "範例", excerpt: "摘要", category: null, coverImage: null, publishedAt: null }} />);
  expect(screen.getByText("實戰案例").closest("a")).toHaveAttribute("href", "/cases/demo");
});

it("搜尋卡片的案例沒有圖片時不顯示圖框與預設圖；文章照常顯示預設圖", () => {
  const post = { slug: "demo", title: "範例", excerpt: "摘要", category: null, coverImage: null, publishedAt: null };
  const { rerender, container } = render(<SearchResultCard post={{ ...post, type: "CASE" }} />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(container.querySelector(".aspect-square")).toBeNull();

  rerender(<SearchResultCard post={{ ...post, type: "CASE", coverImage: "/images/case.png" }} />);
  expect(screen.getByRole("img", { name: "範例" })).toBeInTheDocument();
  rerender(<SearchResultCard post={{ ...post, type: "ARTICLE" }} />);
  expect(screen.getByRole("img", { name: "範例" })).toBeInTheDocument();
});

it("列表卡片只顯示指標名稱與數值；沒有公開客戶名稱時標示匿名，沒有圖片時不留圖框", async () => {
  await show();

  const card = screen.getByRole("link", { name: /案例標題/ });
  expect(card).toHaveTextContent("客戶名稱已匿名");
  expect(card).toHaveTextContent("+804");
  expect(card).not.toHaveTextContent(/2026 上半年|平台後台/);
  expect(within(card).queryByRole("img")).toBeNull();
});

it("列表卡片使用案例封面，站外圖片直接載入原網址", async () => {
  state.cases = [{ ...demo, coverImage: "/images/post.png", caseInfo: { ...demo.caseInfo, cover: { image: "https://img.example/a.png", alt: "案例圖" } } }];

  await show();

  expect(screen.getByRole("img", { name: "案例圖" })).toHaveAttribute("src", "https://img.example/a.png");
});
