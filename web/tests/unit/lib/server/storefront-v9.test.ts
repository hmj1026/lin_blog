import { beforeEach, describe, expect, it, vi } from "vitest";
import { fillFeatured, getV9Home, getV9Shell, type V9Block } from "@/lib/server/storefront-v9";
import { postsQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { DEFAULT_HOMEPAGE, type Homepage, type HomeSection } from "@/modules/site-appearance/domain/homepage";
import { defaultArrangement, type LayoutContent } from "@/modules/site-appearance/domain/layout-content";
import type { LayoutBlockKey } from "@/modules/site-appearance/client";
import { servicesPageSchema } from "@/modules/site-pages/client";
import { hasPublishedTools, listPublicTools } from "@/lib/server/tools-page";

vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: vi.fn() }));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools: vi.fn(), hasPublishedTools: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  inquiryQueries: {},
  postsQueries: { listPublishedPosts: vi.fn(), listPublishedPostsByIds: vi.fn(), listPublishedPostsPaginated: vi.fn() },
  siteAppearanceQueries: { getHomepage: vi.fn(), getLayoutContent: vi.fn() },
  sitePagesQueries: { getCollaboration: vi.fn(), getServices: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn() },
}));

const post = (id: string) => ({
  id, type: "ARTICLE", slug: id, title: `標題 ${id}`, excerpt: `摘要 ${id}`, coverImage: null, status: "PUBLISHED",
  publishedAt: new Date("2026-01-02T00:00:00Z"), createdAt: new Date("2026-01-01T00:00:00Z"), deletedAt: null, categories: [], tags: [],
});
const ids = (items: Array<{ id: string }>) => items.map(({ id }) => id);
const image = (name: string) => ({ image: `/images/${name}.jpg`, alt: name, focus: { x: 80, y: 20 } });

describe("精選補位", () => {
  const latest = ["x", "y", "z", "w", "v"].map(post);

  it("不可讀的位置由最新文章補上，其他位置不變", () => {
    const { lead, rest } = fillFeatured(["a", "b", "c"], [post("a"), post("c")], latest);
    expect(ids(lead)).toEqual(["a", "x", "c"]);
    expect(ids(rest)).toEqual(["y", "z", "w", "v"]);
  });

  it("重新發布後回到原位", () => {
    expect(ids(fillFeatured(["a", "b", "c"], ["a", "b", "c"].map(post), latest).lead)).toEqual(["a", "b", "c"]);
  });

  it("沒有選滿三篇也補到三篇，且不重複", () => {
    const { lead } = fillFeatured(["x"], [post("x")], latest);
    expect(ids(lead)).toEqual(["x", "y", "z"]);
  });

  it("重複指定的文章只出現一次，空出的位置照常補位", () => {
    expect(ids(fillFeatured(["a", "a", "b"], [post("a"), post("a"), post("b")], latest).lead)).toEqual(["a", "b", "x"]);
  });

  it("文章不足時不留空格", () => {
    expect(ids(fillFeatured(["a", "b", "c"], [post("c")], [post("x")]).lead)).toEqual(["x", "c"]);
    expect(fillFeatured([], [], []).lead).toEqual([]);
  });
});

/** 共用首頁內容，只覆寫指定的區塊。 */
const homepage = (patches: Partial<Record<HomeSection["key"], Partial<HomeSection>>> = {}, rest: Partial<Homepage> = {}): Homepage => ({
  ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, ...patches[section.key] })), ...rest,
});
const arrange = (keys: LayoutBlockKey[], showLatest = true) => {
  const base = defaultArrangement("V9");
  const rest = base.blocks.filter(({ key }) => !keys.includes(key)).map(({ key }) => ({ key, enabled: false }));
  return { V9: { ...base, blocks: [...keys.map((key) => ({ key, enabled: true })), ...rest], options: { showLatest } } };
};
function given({ published = homepage(), layout = {}, services = {}, settings = {} }: {
  published?: Homepage; layout?: Partial<LayoutContent>; services?: object; settings?: object;
} = {}) {
  vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(published);
  vi.mocked(siteAppearanceQueries.getLayoutContent).mockResolvedValue({
    layout: "V9", arrangements: {}, sectionExtras: {}, placements: {}, ...layout,
  });
  vi.mocked(sitePagesQueries.getServices).mockResolvedValue(servicesPageSchema.parse(services));
  vi.mocked(sitePagesQueries.getCollaboration).mockResolvedValue({ published: false } as never);
  vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ siteName: "行銷靈感誌", showAbout: true, showContact: true, ...settings } as never);
  vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue({ data: [], pagination: { total: 1 } } as never);
  vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([]);
  vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([]);
  vi.mocked(listPublicTools).mockResolvedValue([]);
  vi.mocked(hasPublishedTools).mockResolvedValue(false);
}
const service = (id: string, enabled = true) => ({ id, name: `服務 ${id}`, summary: "說明", items: ["項目"], enabled });
const block = <K extends V9Block["key"]>(blocks: V9Block[], key: K) =>
  blocks.find((item) => item.key === key) as Extract<V9Block, { key: K }> | undefined;

describe("V9 首頁資料", () => {
  beforeEach(() => vi.resetAllMocks());

  it("依編排的順序與開關列出區塊，不看共用區塊的開關", async () => {
    given({
      published: homepage({ hero: { title: "主標", enabled: false }, about: { title: "關於" } }),
      layout: { arrangements: arrange(["about", "hero"]) },
    });
    const { blocks, siteName } = await getV9Home();
    expect(blocks.map(({ key }) => key)).toEqual(["about", "hero"]);
    expect(siteName).toBe("行銷靈感誌");
  });

  it("沒有內容的區塊不輸出；尚未設定編排時用預設順序，工具箱不出現", async () => {
    given({ published: homepage({ hero: { title: "主標" } }) });
    expect((await getV9Home()).blocks.map(({ key }) => key)).toEqual(["hero"]);
  });

  it("草稿的編排、文字與圖片取代公開值，缺少的部分沿用公開值", async () => {
    given({
      published: homepage({ life: { title: "公開" } }),
      layout: { arrangements: arrange(["life"]), placements: { life: image("public") } },
    });
    vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([post("l")] as never);
    const draft = homepage({ life: { title: "草稿" } });
    expect(block((await getV9Home(draft)).blocks, "life")).toMatchObject({ title: "草稿", image: image("public") });
    const { blocks } = await getV9Home({ ...draft, arrangements: arrange(["life"]), placements: { life: image("draft") } });
    expect(block(blocks, "life")).toMatchObject({ image: image("draft") });
    expect(block((await getV9Home({ ...draft, placements: {} })).blocks, "life")).toMatchObject({ image: null });
  });

  describe("文章內容", () => {
    const layout = (showLatest = true) => ({ arrangements: arrange(["content"], showLatest) });

    it("缺一篇時只查一次，篇數為缺額加最新四篇，排除上方文章與生活文章", async () => {
      given({ published: homepage({ featured: { title: "精選", postIds: ["a", "b", "c"] } }), layout: layout() });
      vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([post("a"), post("c")] as never);
      vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue(["x", "y", "z", "w", "v"].map(post) as never);
      const content = block((await getV9Home()).blocks, "content")!;
      expect(content.lead.map(({ title }) => title)).toEqual(["標題 a", "標題 x", "標題 c"]);
      expect(content.latest.map(({ title }) => title)).toEqual(["標題 y", "標題 z", "標題 w", "標題 v"]);
      expect(content.lead[0]).toMatchObject({ excerpt: "摘要 a", date: "2026-01-02" });
      expect(postsQueries.listPublishedPosts).toHaveBeenCalledExactlyOnceWith({ purpose: "PROFESSIONAL", excludeIds: ["a", "c"], take: 5 });
    });

    it("重複指定的文章不佔候選名額", async () => {
      given({ published: homepage({ featured: { postIds: ["a", "a", "a"] } }), layout: layout(false) });
      vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([post("a")] as never);
      vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([post("x"), post("y")] as never);
      expect(block((await getV9Home()).blocks, "content")!.lead.map(({ title }) => title)).toEqual(["標題 a", "標題 x", "標題 y"]);
      expect(postsQueries.listPublishedPostsByIds).toHaveBeenCalledWith(["a"]);
      expect(postsQueries.listPublishedPosts).toHaveBeenCalledWith(expect.objectContaining({ take: 2 }));
    });

    it("三篇都可讀且關閉最新文章時不查候選", async () => {
      given({ published: homepage({ featured: { postIds: ["a", "b", "c"] } }), layout: layout(false) });
      vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue(["a", "b", "c"].map(post) as never);
      expect(block((await getV9Home()).blocks, "content")).toMatchObject({ latest: [] });
      expect(postsQueries.listPublishedPosts).not.toHaveBeenCalled();
    });

    it("專用封面只套用在原本的精選文章", async () => {
      given({
        published: homepage({ featured: { postIds: ["a", "b"], coverOverrides: [
          { postId: "a", image: "/images/a.jpg", imageAlt: "甲" }, { postId: "b", image: "/images/b.jpg", imageAlt: "乙" },
        ] } }), layout: layout(false),
      });
      vi.mocked(postsQueries.listPublishedPostsByIds).mockResolvedValue([post("a")] as never);
      vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([post("x")] as never);
      expect(block((await getV9Home()).blocks, "content")!.lead.map((card) => card.image)).toEqual(["/images/a.jpg", null]);
    });
  });

  describe("專業服務", () => {
    const layout = (serviceIds: string[] = []): Partial<LayoutContent> => ({
      arrangements: arrange(["services"]), placements: { "service:b": image("b") },
      sectionExtras: { services: { eyebrow: "", title: "服務", description: "", links: [{ label: "全部", href: "" }], serviceIds } },
    });
    const services = { published: true, services: ["a", "b", "c", "d", "e", "f"].map((id) => service(id, id !== "c")) };

    it("沒有指定時依服務頁順序取前五項上架服務，連到該項錨點", async () => {
      given({ layout: layout(), services });
      const found = block((await getV9Home()).blocks, "services")!;
      expect(found.items.map(({ id }) => id)).toEqual(["a", "b", "d", "e", "f"]);
      expect(found.items[1]).toMatchObject({ href: "/services#service-b", image: image("b") });
      expect(found.items[0].image).toBeNull();
      expect(found.links).toEqual([{ label: "全部", href: "/services" }]);
    });

    it("只列出指定且上架的服務，依指定順序；全部下架時不顯示", async () => {
      given({ layout: layout(["e", "c", "a"]), services });
      expect(block((await getV9Home()).blocks, "services")!.items.map(({ id }) => id)).toEqual(["e", "a"]);
      given({ layout: layout(["c"]), services });
      expect((await getV9Home()).blocks).toEqual([]);
    });

    it("服務頁未公開時不顯示", async () => {
      given({ layout: layout(), services: { ...services, published: false } });
      expect((await getV9Home()).blocks).toEqual([]);
    });
  });

  describe("行銷工具箱", () => {
    const tool = (id: string, day: number) => ({ id, slug: id, publishedAt: new Date(Date.UTC(2026, 0, day)) });
    const tools = [tool("a", 1), tool("b", 4), tool("c", 2), tool("d", 3)];
    const layout = (toolIds: string[] = [], links: Array<{ label: string; href: string }> = []): Partial<LayoutContent> => ({
      arrangements: arrange(["tools"]),
      sectionExtras: { tools: { eyebrow: "", title: "工具", description: "說明", links, toolIds } },
    });
    const found = async () => block((await getV9Home()).blocks, "tools");
    const slugs = async () => (await found())?.items.map(({ slug }) => slug);
    const show = (content: Partial<LayoutContent>, list = tools) => {
      given({ layout: content });
      vi.mocked(listPublicTools).mockResolvedValue(list as never);
      vi.mocked(hasPublishedTools).mockResolvedValue(list.length > 0);
    };

    it("沒有挑選時顯示最新上架的 3 個，預設連到工具箱", async () => {
      show(layout());
      expect(await slugs()).toEqual(["b", "d", "c"]);
      expect(await found()).toMatchObject({ title: "工具", links: [{ label: "全部工具", href: "/tools" }] });
    });

    it("依挑選順序顯示；下架或刪除的略過，不補其他工具", async () => {
      show(layout(["c", "gone", "a"]));
      expect(await slugs()).toEqual(["c", "a"]);
    });

    it("挑選的都下架或沒有上架工具時整個區塊不顯示", async () => {
      show(layout(["gone"]));
      expect(await found()).toBeUndefined();
      show(layout(), []);
      expect(await found()).toBeUndefined();
    });

    it("已設定的連結沿用", async () => {
      show(layout([], [{ label: "看全部", href: "" }]));
      expect((await found())?.links).toEqual([{ label: "看全部", href: "/tools" }]);
    });
  });

  describe("導覽的工具箱", () => {
    const enabled = { ...DEFAULT_HOMEPAGE, navItems: DEFAULT_HOMEPAGE.navItems.map((item) => (item.key === "tools" ? { ...item, enabled: true } : item)) };
    const labels = async () => (await getV9Shell()).navItems.map(({ href }) => href);

    it("開啟且有上架工具才列出；預設關閉", async () => {
      given({ published: enabled });
      expect(await labels()).not.toContain("/tools");
      vi.mocked(hasPublishedTools).mockResolvedValue(true);
      expect(await labels()).toContain("/tools");
      vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(DEFAULT_HOMEPAGE);
      expect(await labels()).not.toContain("/tools");
    });

    it("導覽關閉且合作區塊沒有連到工具箱時，頁首頁尾不查詢工具", async () => {
      given();
      await getV9Shell();
      expect(hasPublishedTools).not.toHaveBeenCalled();
    });

    it("合作區塊連到工具箱的按鈕，沒有上架工具時不顯示", async () => {
      const cta = { eyebrow: "", title: "合作", description: "", links: [{ label: "看工具", href: "/tools" }] };
      given({ layout: { sectionExtras: { cta } } });
      expect((await getV9Shell()).cta?.links).toEqual([]);
      vi.mocked(hasPublishedTools).mockResolvedValue(true);
      expect((await getV9Shell()).cta?.links).toEqual(cta.links);
    });

    it("首頁工具區塊與導覽都關閉時，不讀取工具內容", async () => {
      given();
      await getV9Home();
      await getV9Shell();
      expect(listPublicTools).not.toHaveBeenCalled();
    });
  });

  it("連到未發布頁面的按鈕不顯示", async () => {
    given({
      published: homepage({ hero: { title: "主標", image: "/images/hero.jpg", imageAlt: "主圖", links: [{ label: "文章", href: "/blog" }, { label: "服務", href: "/services" }] } }),
      layout: { arrangements: arrange(["hero"]), sectionExtras: { hero: { focus: { x: 90, y: 30 } } } },
    });
    expect(block((await getV9Home()).blocks, "hero")).toMatchObject({
      links: [{ label: "文章", href: "/blog" }], image: { image: "/images/hero.jpg", alt: "主圖", focus: { x: 90, y: 30 } },
    });
  });

  it("讀取失敗時拋錯，不回退成空白首頁（ADR-0008）", async () => {
    given();
    vi.mocked(siteAppearanceQueries.getLayoutContent).mockRejectedValue(new Error("db down"));
    await expect(getV9Home()).rejects.toThrow("db down");
  });
});

describe("合作區塊", () => {
  beforeEach(() => vi.resetAllMocks());
  const cta = (title: string) => ({ eyebrow: "", title, description: "說明", links: [{ label: "聊聊", href: "" }] });

  it("標題空白時不顯示；沒有填網址時連到合作聯絡", async () => {
    given({ layout: { sectionExtras: { cta: cta(" ") } } });
    expect((await getV9Shell()).cta).toBeNull();
    given({ layout: { sectionExtras: { cta: cta("合作嗎") }, placements: { cta: image("cta") } } });
    expect((await getV9Shell()).cta).toMatchObject({ title: "合作嗎", links: [{ label: "聊聊", href: "/contact" }], image: image("cta") });
  });

  it("合作聯絡頁未公開時不顯示連過去的按鈕", async () => {
    given({ layout: { sectionExtras: { cta: cta("合作嗎") } }, settings: { showContact: false } });
    expect((await getV9Shell()).cta).toMatchObject({ links: [], image: null });
  });
});
