import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AboutPage from "@/app/(frontend)/about/page";
import PostPage from "@/app/(frontend)/blog/[slug]/page";
import BlogPage from "@/app/(frontend)/blog/page";
import CasePage from "@/app/(frontend)/cases/[slug]/page";
import CasesPage from "@/app/(frontend)/cases/page";
import CategoryPage from "@/app/(frontend)/category/[category]/page";
import CollaborationPage from "@/app/(frontend)/collaboration/page";
import ContactPage from "@/app/(frontend)/contact/page";
import LifePage from "@/app/(frontend)/life/page";
import TagPage from "@/app/(frontend)/tag/[tag]/page";
import type { PageTemplates, RenderedContent } from "@/components/templates/types";
import { postsQueries } from "@/lib/server-queries";

/** 版型自訂範本的替身：只記下收到的資料，什麼都不畫。 */
const received = vi.hoisted(() => vi.fn((props: Record<string, unknown>) => props));
vi.mock("@/components/layouts", () => {
  const template = (props: Record<string, unknown>) => { received(props); return <div data-testid="custom" />; };
  return {
    LAYOUT_COMPONENTS: {
      EDITORIAL: { templates: { post: template, case: template, contentPage: template, postList: template, caseList: template, contact: template } },
    },
  };
});
vi.mock("@/lib/server/storefront", () => ({
  getActiveLayout: async () => ({ layout: "EDITORIAL" }),
  getPublishedPages: async () => ({}),
}));
const canPreviewDraft = vi.hoisted(() => vi.fn(async () => false));
vi.mock("@/lib/server/draft-preview", () => ({ canPreviewDraft }));
vi.mock("@/lib/frontend/public-settings", () => ({ readPublicSettings: async () => null }));
vi.mock("@/components/post-view-tracker", () => ({
  PostViewTracker: ({ slug, source }: { slug: string; source: string }) => <span data-testid="tracker">{`${slug} ${source}`}</span>,
}));

const DIRTY = "<h2>段落</h2><script>steal()</script>";
const settings = {
  showAbout: true, showContact: true, showCases: true, aboutContent: DIRTY, aboutAllowRawHtml: false, showLine: true, lineUrl: "https://line.me/",
};
vi.mock("@/lib/server-queries", () => {
  const empty = { data: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } };
  return {
    postsQueries: {
      getReadablePostBySlug: vi.fn(),
      getPreviewPost: vi.fn(),
      getCategoryBySlug: vi.fn(),
      findTagsBySlugOrName: vi.fn(async () => [{ name: "標籤", deletedAt: null }]),
      listPublishedPosts: vi.fn(),
      listPublicIndustries: vi.fn(async () => []),
      listRelatedPublishedPosts: vi.fn(),
      listActiveCategories: vi.fn(async () => []),
      listActiveTags: vi.fn(async () => []),
      listPublishedPostsPaginated: vi.fn(async () => empty),
    },
    siteSettingsQueries: { getDefault: async () => settings },
    sitePagesQueries: {
      getCollaboration: async () => ({ published: true, content: DIRTY, allowRawHtml: false, showRawHtmlToc: false }),
    },
    inquiryQueries: { getFormAvailability: async () => ({ available: false, types: [], services: [] }) },
  };
});

const post = (type: "ARTICLE" | "CASE") => ({
  slug: "demo", type, status: "PUBLISHED", title: "標題", excerpt: "摘要", content: DIRTY, allowRawHtml: false, publishedAt: new Date(0),
  categories: [], tags: [], author: null,
});
const params = Promise.resolve({ slug: "demo" });
const lastProps = () => received.mock.lastCall![0];
/** 範本收到的任何資料都不含未消毒的內文。 */
const expectClean = () => expect(JSON.stringify(lastProps(), (key, value) => (key === "discovery" ? undefined : value))).not.toContain("steal()");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(postsQueries.listRelatedPublishedPosts).mockResolvedValue([post("ARTICLE")] as never);
});

describe.each([["ARTICLE", PostPage], ["CASE", CasePage]] as const)("版型自訂 %s 範本", (type, Page) => {
  beforeEach(() => void vi.mocked(postsQueries.getReadablePostBySlug).mockResolvedValue(post(type) as never));

  it("結構化資料與瀏覽計數仍由路由輸出", async () => {
    const { container } = render(await Page({ params }));
    expect(screen.getByTestId("custom")).toBeInTheDocument();
    const jsonLd = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(jsonLd).toMatchObject({ headline: "標題" });
    expect(screen.getByTestId("tracker")).toHaveTextContent("demo frontend");
  });

  it("只拿到處理過的內文與探索面板的位置", async () => {
    render(await Page({ params }));
    expect(lastProps().content).toMatchObject({ html: expect.stringContaining("段落"), strategy: "inline", tocItems: expect.any(Array) });
    expect(Object.keys(lastProps().discovery as object).sort()).toEqual(["grid", "sidebar", "stacked"]);
    expectClean();
  });
});

describe("版型自訂其他範本", () => {
  it.each([["about", AboutPage], ["collaboration", CollaborationPage]] as const)("%s 只拿到處理過的內文與頁面種類", async (kind, Page) => {
    render(await Page());
    expect(lastProps()).toMatchObject({ kind, content: { strategy: "inline" } });
    expectClean();
  });

  it("聯絡頁只拿到社群連結設定，不含其他頁面的內文", async () => {
    render(await ContactPage({ searchParams: Promise.resolve({}) }));
    expect(lastProps().settings).toMatchObject({ showLine: true, lineUrl: "https://line.me/" });
    expectClean();
  });

  it.each([
    ["文章總覽", () => BlogPage({})],
    ["分類", () => CategoryPage({ params: Promise.resolve({ category: "demo" }) })],
    ["標籤", () => TagPage({ params: Promise.resolve({ tag: "demo" }) })],
    ["生活", () => LifePage({})],
    ["案例列表", () => CasesPage({})],
  ])("%s交給範本的文章不含 content 與 allowRawHtml", async (_name, page) => {
    const paginated = { data: [post("ARTICLE")], pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 } };
    vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue(paginated as never);
    vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([post("ARTICLE")] as never);
    vi.mocked(postsQueries.getCategoryBySlug).mockResolvedValue({ name: "分類", slug: "demo", purpose: "LIFE", showOnSite: true, deletedAt: null } as never);
    // 生活頁是回傳另一個非同步元件的路由
    render(await page());
    const { posts, cases } = lastProps() as { posts?: object[]; cases?: { post: object }[] };
    const delivered = posts ?? cases!.map((item) => item.post);
    expect(delivered).toHaveLength(1);
    expect(Object.keys(delivered[0])).not.toContain("content");
    expect(Object.keys(delivered[0])).not.toContain("allowRawHtml");
  });
});

describe("草稿預覽", () => {
  it.each([["ARTICLE", PostPage], ["CASE", CasePage]] as const)("%s 的瀏覽計數來源為 preview", async (type, Page) => {
    canPreviewDraft.mockResolvedValueOnce(true);
    vi.mocked(postsQueries.getPreviewPost).mockResolvedValue(post(type) as never);
    render(await Page({ params }));
    expect(screen.getByTestId("tracker")).toHaveTextContent("demo preview");
  });
});

describe("內文型別", () => {
  beforeEach(() => void vi.mocked(postsQueries.getReadablePostBySlug).mockResolvedValue(
    { ...post("ARTICLE"), allowRawHtml: true } as never));

  it("原始 HTML 內容放在 rawHtml，沒有 html", async () => {
    render(await PostPage({ params }));
    const content = lastProps().content as object;
    expect(content).toMatchObject({ strategy: "iframe", rawHtml: expect.stringContaining("段落") });
    expect(content).not.toHaveProperty("html");
  });

  it("原始 HTML 不能直接放進 dangerouslySetInnerHTML", () => {
    const unsafe = (content: RenderedContent) => [
      // @ts-expect-error 未分辨內文種類前沒有 html 可用
      <div key="any" dangerouslySetInnerHTML={{ __html: content.html }} />,
      content.strategy === "iframe"
        // @ts-expect-error 原始 HTML 未消毒，型別上不是字串
        ? <div key="raw" dangerouslySetInnerHTML={{ __html: content.rawHtml }} />
        : <div key="safe" dangerouslySetInnerHTML={{ __html: content.html }} />,
    ];
    expect(unsafe).toBeTypeOf("function");
  });
});

describe("範本型別", () => {
  it("只接受同步元件", () => {
    // @ts-expect-error 頁面測試只 await 路由本身，非同步範本會渲染不出來
    const asyncTemplate: PageTemplates["contact"] = async () => null;
    expect(asyncTemplate).toBeTypeOf("function");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { ToolDetail } from "@/components/templates/tool-detail";
import { toPublicTool } from "@/modules/tools/client";

vi.mock("@/components/tools/interactive-loaders", async () => ({
  Calculator: (await import("@/components/tools/calculator")).Calculator,
  Checklist: () => null,
  PromptLibrary: () => null,
}));

it("停用 JavaScript 時仍輸出試算器預設數字與結果", () => {
  const tool = toPublicTool({
    slug: "budget",
    kind: "CALCULATOR",
    calculatorKey: "ad-budget",
    content: {
      name: "預算",
      summary: "估算費用",
      whenToUse: "規劃時",
      next: { type: "none" },
      seoTitle: "",
      seoDescription: "",
      ogImage: "",
      defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 },
    },
  });
  expect(tool).not.toBeNull();
  const html = renderToStaticMarkup(<ToolDetail tool={tool!} next={null} html={null} />);
  const dom = new DOMParser().parseFromString(html, "text/html");
  expect(dom.querySelector(".tool-result-primary")?.textContent).toContain("32,000 元");
  expect(dom.querySelector("input")?.getAttribute("value")).toBe("20");
});
