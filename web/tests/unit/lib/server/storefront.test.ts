import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPreviewLayout } from "@/lib/server/draft-preview";
import {
  describeFeaturedCaseProblem, findHomepageReferences, getActiveLayout, getEditorialHome, getHeaderNavigation, getPublishedPages, getServicesPageView, isUnpublishedPage,
} from "@/lib/server/storefront";
import { inquiryQueries, postsQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { servicesPageSchema } from "@/modules/site-pages/client";
import { DEFAULT_HOMEPAGE, type HomeSection } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  inquiryQueries: { getFormAvailability: vi.fn() },
  postsQueries: {
    listPublishedPosts: vi.fn(), listPublishedPostsByIds: vi.fn(), listActiveCategories: vi.fn(), listAllCategories: vi.fn(),
    listPublishedPostsPaginated: vi.fn(), getPostById: vi.fn(),
  },
  siteAppearanceQueries: { getLayout: vi.fn(), getHomepage: vi.fn(), getLayoutContent: vi.fn() },
  sitePagesQueries: { getCollaboration: vi.fn(), getServices: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn() },
}));
const tools = vi.hoisted(() => ({ list: vi.fn(), has: vi.fn() }));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools: tools.list, hasPublishedTools: tools.has }));

beforeEach(() => vi.resetAllMocks());

describe("頁首的工具箱", () => {
  const header = (enabled: boolean) => {
    given(null, 0, false);
    tools.has.mockResolvedValue(true);
    return getHeaderNavigation({
      ...DEFAULT_HOMEPAGE, navItems: DEFAULT_HOMEPAGE.navItems.map((item) => (item.key === "tools" ? { ...item, enabled } : item)),
    });
  };

  it("導覽關閉時不查詢工具", async () => {
    expect((await header(false)).navItems.map(({ href }) => href)).not.toContain("/tools");
    expect(tools.has).not.toHaveBeenCalled();
    expect(tools.list).not.toHaveBeenCalled();
  });

  it("導覽開啟時只問有沒有上架工具", async () => {
    expect((await header(true)).navItems.map(({ href }) => href)).toContain("/tools");
    expect(tools.list).not.toHaveBeenCalled();
  });

  it("查詢失敗時拋錯", async () => {
    given(null, 0, false);
    tools.has.mockRejectedValue(new Error("db down"));
    await expect(getPublishedPages()).rejects.toThrow("db down");
  });
});

describe("目前要顯示的版型", () => {
  beforeEach(() => {
    vi.mocked(getPreviewLayout).mockResolvedValue(null);
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValue("CLASSIC");
  });

  it("沒有預覽時使用啟用中的版型", async () => {
    expect(await getActiveLayout()).toEqual({ layout: "CLASSIC", previewing: false });
  });

  it("預覽優先於啟用中的版型", async () => {
    vi.mocked(getPreviewLayout).mockResolvedValue("EDITORIAL");
    expect(await getActiveLayout()).toEqual({ layout: "EDITORIAL", previewing: true });
    expect(siteAppearanceQueries.getLayout).not.toHaveBeenCalled();
  });

  it("讀取失敗時拋錯，不回退成預設版型（ADR-0008）", async () => {
    vi.mocked(siteAppearanceQueries.getLayout).mockRejectedValue(new Error("db down"));
    await expect(getActiveLayout()).rejects.toThrow("db down");
  });
});

/** 設定各來源的發布狀態。 */
function given(settings: object | null, cases: number, collaboration: boolean, services = false) {
  vi.mocked(sitePagesQueries.getServices).mockResolvedValue({ published: services } as never);
  vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue(settings as never);
  vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue({ data: [], pagination: { total: cases } } as never);
  vi.mocked(sitePagesQueries.getCollaboration).mockResolvedValue({ published: collaboration } as never);
  tools.has.mockResolvedValue(false);
}

describe("已發布的獨立頁面", () => {
  it.each([["LECTURE", false], ["PROJECT", true]] as const)("公開與預覽服務頁只有 %s 類型時的詢問連結", async (fieldGroup, expected) => {
    given({ showContact: true }, 0, false, true);
    vi.mocked(inquiryQueries.getFormAvailability).mockResolvedValue({
      available: true, reasons: [], services: [], types: [{ id: "1", slug: "custom", name: "合作", hint: "", fieldGroup }],
    });
    expect((await getServicesPageView(servicesPageSchema.parse({}))).contactOpen).toBe(expected);
  });

  it("尚未建立設定時只有文章總覽", async () => {
    given(null, 0, false);
    expect(await getPublishedPages()).toEqual({
      blog: true, about: false, cases: false, collaboration: false, contact: false, services: false, tools: false,
    });
  });

  it("依各頁的發布狀態回報", async () => {
    given({ showBlogLink: false, showAbout: true, showContact: true }, 1, true, true);
    expect(await getPublishedPages()).toEqual({
      blog: false, about: true, cases: true, collaboration: true, contact: true, services: true, tools: false,
    });
  });

  it("草稿預覽以草稿的開關取代公開的值，沒有的欄位沿用公開值", async () => {
    given({ showBlogLink: true, showAbout: false, showCases: true }, 1, false);
    expect(await getPublishedPages({ ...DEFAULT_HOMEPAGE, showAbout: true, showCases: false }))
      .toMatchObject({ blog: true, about: true, cases: false });
  });

  it("只有內建頁面未發布時才算失效連結，文章總覽永遠可以開啟", async () => {
    given({ showBlogLink: false }, 0, false);
    const pages = await getPublishedPages();
    expect(["/about", "/cases", "/collaboration", "/contact", "/services"].every((href) => isUnpublishedPage(href, pages))).toBe(true);
    expect(["/blog", "/category/life", "https://example.com/about", "/cases/demo"].some((href) => isUnpublishedPage(href, pages))).toBe(false);
  });
});

describe("後台精選案例診斷", () => {
  it("未指定案例時不查詢，也不顯示刪除提醒", async () => {
    expect(await describeFeaturedCaseProblem("")).toBeNull();
    expect(postsQueries.getPostById).not.toHaveBeenCalled();
  });

  it.each([
    ["ARTICLE", "DRAFT", "指定的內容已改為文章"],
    ["CASE", "DRAFT", "指定的案例尚未公開（草稿、排程或已下架）"],
    ["CASE", "PUBLISHED", "指定的案例標題仍含「【範例】」"],
  ])("依類型、公開狀態、範例標記的順序說明原因，不透露標題（%s，%s）", async (type, status, reason) => {
    vi.mocked(postsQueries.getPostById).mockResolvedValue({
      type, status, title: "機密【範例】提案", publishedAt: null, deletedAt: null,
    } as never);
    expect(await describeFeaturedCaseProblem("demo")).toBe(reason);
  });
});

const post = (slug: string, categories: string[] = []) =>
  ({ slug, type: "ARTICLE", title: `標題 ${slug}`, coverImage: null, categories: categories.map((name) => ({ name })) }) as never;
const category = (id: string) => ({ id, slug: `slug-${id}`, name: `分類 ${id}` }) as never;

/** 覆寫指定區塊的設定。 */
function configure(patches: Partial<Record<HomeSection["key"], Partial<HomeSection>>>) {
  vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
    ...DEFAULT_HOMEPAGE,
    sections: DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, ...patches[section.key] })),
  });
}
const keys = async () => (await getEditorialHome()).sections.map((section) => section.key);
const section = async (key: string) => (await getEditorialHome()).sections.find((item) => item.key === key);

describe("編輯風首頁資料", () => {
  beforeEach(() => {
    configure({});
    given({ siteName: "行銷靈感誌", showAbout: true }, 0, false);
    vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([]);
    vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([]);
    vi.mocked(postsQueries.listActiveCategories).mockResolvedValue([]);
  });

  it("沒有內容的區塊不顯示", async () => {
    expect(await keys()).toEqual([]);
  });

  it("依設定的順序顯示，關閉的區塊不讀取資料", async () => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE,
      sections: [...DEFAULT_HOMEPAGE.sections].reverse().map((item) => ({ ...item, title: "標題", enabled: item.key !== "latest" })),
    });
    vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([post("a")]);
    vi.mocked(postsQueries.listActiveCategories).mockResolvedValue([category("1")]);
    expect(await keys()).toEqual(["life", "about", "topics", "hero"]);
    expect(postsQueries.listPublishedPosts).toHaveBeenCalledTimes(1);
  });

  it("最新文章與生活靈感各自以用途、分類與篇數查詢", async () => {
    configure({ latest: { count: 9, categoryIds: ["c1"] } });
    await getEditorialHome();
    expect(postsQueries.listPublishedPosts).toHaveBeenCalledWith({ purpose: "PROFESSIONAL", categoryIds: ["c1"], take: 9 });
    expect(postsQueries.listPublishedPosts).toHaveBeenCalledWith({ purpose: "LIFE", categoryIds: [], take: 3 });
  });

  it("卡片不帶出「未分類」，沒有封面時留給畫面處理", async () => {
    vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([post("a", ["策略"]), post("b")]);
    expect((await section("featured"))?.posts).toEqual([
      { href: "/blog/a", title: "標題 a", category: "策略", image: null },
      { href: "/blog/b", title: "標題 b", category: null, image: null },
    ]);
  });

  describe("精選與最新文章", () => {
    const featured = (slug: string) => ({ ...(post(slug) as object), id: `id-${slug}`, coverImage: "/own.png", coverImageAlt: "原封面" }) as never;
    const latestCall = () => vi.mocked(postsQueries.listPublishedPosts).mock.calls.map(([params]) => params)
      .find((params) => params?.purpose === "PROFESSIONAL");

    beforeEach(() => vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([featured("a"), featured("b")]));

    it("最新文章在查詢時排除顯示中的精選", async () => {
      await getEditorialHome();
      expect(latestCall()).toMatchObject({ excludeIds: ["id-a", "id-b"], take: 6 });
    });

    it.each([
      ["關閉排除", { latest: { excludeFeatured: false } }],
      ["精選區未顯示", { featured: { enabled: false } }],
    ])("%s時不排除", async (_name, patches) => {
      configure(patches);
      await getEditorialHome();
      expect(latestCall()?.excludeIds).toBeUndefined();
    });

    it("精選使用首頁專用封面與替代文字，其他文章維持原封面", async () => {
      configure({ featured: { coverOverrides: [{ postId: "id-b", image: "/api/files/x", imageAlt: "首頁封面" }] } });
      expect((await section("featured"))?.posts).toMatchObject([
        { image: "/own.png", imageAlt: "原封面" },
        { image: "/api/files/x", imageAlt: "首頁封面" },
      ]);
    });

    it("草稿預覽同樣排除草稿中的精選", async () => {
      await getEditorialHome(DEFAULT_HOMEPAGE);
      expect(siteAppearanceQueries.getHomepage).not.toHaveBeenCalled();
      expect(latestCall()).toMatchObject({ excludeIds: ["id-a", "id-b"] });
    });

    it("知識主題只查有公開文章的分類", async () => {
      await getEditorialHome();
      expect(postsQueries.listActiveCategories).toHaveBeenCalledWith({ purpose: "PROFESSIONAL", withPublicPosts: true });
    });
  });

  it("知識主題依指定順序，略過已停用的分類；未指定時全部列出", async () => {
    vi.mocked(postsQueries.listActiveCategories).mockImplementation(async (params) => (params?.purpose === "PROFESSIONAL" ? [category("1"), category("2"), category("3")] : []));
    expect((await section("topics"))?.topics.map((topic) => topic.label)).toEqual(["分類 1", "分類 2", "分類 3"]);
    configure({ topics: { categoryIds: ["3", "gone", "1"] } });
    expect((await section("topics"))?.topics).toEqual([
      { label: "分類 3", href: "/category/slug-3" },
      { label: "分類 1", href: "/category/slug-1" },
    ]);
  });

  it("網址留空時由區塊決定去處", async () => {
    vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([post("a")]);
    vi.mocked(postsQueries.listActiveCategories).mockImplementation(async (params) => [{ ...(category("1") as object), purpose: params?.purpose } as never]);
    expect((await section("latest"))?.links).toEqual([{ label: "所有文章", href: "/blog" }]);
    expect((await section("life"))?.links).toEqual([{ label: "更多日常", href: "/life" }]);
    expect((await section("life"))?.topics).toEqual([{ label: "分類 1", href: "/life/slug-1" }]);
  });

  it("不連到未發布的頁面", async () => {
    configure({
      about: { title: "嗨" },
      hero: { title: "主標", links: [{ label: "沒有網址", href: "" }, { label: "聯絡", href: "/contact" }] },
    });
    expect((await section("about"))?.links).toEqual([{ label: "關於我", href: "/about" }]);
    expect((await section("hero"))?.links).toEqual([]);
  });

  it("讀取失敗時拋錯，不讓空白首頁進快取", async () => {
    vi.mocked(postsQueries.listPublishedPosts).mockRejectedValue(new Error("db down"));
    await expect(getEditorialHome()).rejects.toThrow("db down");
  });
});

describe("分類在首頁的引用", () => {
  beforeEach(() => vi.mocked(siteAppearanceQueries.getLayoutContent).mockResolvedValue({ sectionExtras: {} } as never));

  it("列出指定該分類或連到分類網址的首頁區塊，含停用的區塊", async () => {
    const patches: Partial<Record<HomeSection["key"], Partial<HomeSection>>> = {
      topics: { categoryIds: ["c1"], enabled: false },
      latest: { categoryIds: ["other"] },
      life: { links: [{ label: "日常", href: "/life/daily" }] },
      hero: { links: [{ label: "分類", href: `/category/${encodeURIComponent("舊分類")}` }] },
    };
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, ...patches[section.key] })),
    });
    vi.mocked(postsQueries.listAllCategories).mockResolvedValue([{ id: "c1", slug: "daily", name: "日常" }, { id: "c2", slug: "舊分類", name: "舊" }] as never);

    expect(await findHomepageReferences("c1")).toEqual(["知識主題", "生活靈感"]);
    expect(await findHomepageReferences("c2")).toEqual(["主視覺"]);
    expect(await findHomepageReferences("missing")).toEqual([]);
  });

  it("版型補充內容的連結也算引用", async () => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(DEFAULT_HOMEPAGE);
    vi.mocked(siteAppearanceQueries.getLayoutContent).mockResolvedValueOnce({
      sectionExtras: {
        cta: { links: [{ label: "日常", href: "/life/daily" }] },
        services: { links: [{ label: "其他", href: "/category/other" }], serviceIds: [] },
        hero: { focus: { x: 0, y: 0 } },
      },
    } as never);
    vi.mocked(postsQueries.listAllCategories).mockResolvedValue([{ id: "c1", slug: "daily", name: "日常" }] as never);

    expect(await findHomepageReferences("c1")).toEqual(["合作區塊"]);
  });

  it.each([
    ["代稱", "/blog?category=daily", ["主視覺"]],
    ["名稱", `/blog?page=2&category=${encodeURIComponent("日常")}`, ["主視覺"]],
    ["其他分類", "/blog?category=other", []],
    ["站外網址", "https://example.com/blog?category=daily", []],
  ])("以 /blog?category= 連結（%s）也算引用", async (_name, href, expected) => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE,
      sections: DEFAULT_HOMEPAGE.sections.map((section) => (section.key === "hero" ? { ...section, links: [{ label: "看", href }] } : section)),
    });
    vi.mocked(postsQueries.listAllCategories).mockResolvedValue([{ id: "c1", slug: "daily", name: "日常" }] as never);

    expect(await findHomepageReferences("c1")).toEqual(expected);
  });
});
