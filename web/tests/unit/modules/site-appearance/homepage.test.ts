import { describe, expect, it, vi } from "vitest";
import { createSiteAppearanceUseCases } from "@/modules/site-appearance/application/use-cases";
import {
  DEFAULT_HOMEPAGE, describeDraftChanges, homepageDraftSchema, homepageSchema, parsePublishableHomepage, toRenderableHomepage, type Homepage,
} from "@/modules/site-appearance/domain/homepage";

/** 以記憶體保存首頁設定的假 repository。 */
function setup(stored: { sections: unknown; navItems: unknown } | null = null) {
  const repo = {
    getLayout: vi.fn(async () => null),
    getHomepage: vi.fn(async () => stored),
    getLayoutContent: vi.fn(async () => null),
  };
  const onInvalid = vi.fn();
  return { repo, onInvalid, useCases: createSiteAppearanceUseCases({ repo, onInvalid }) };
}

/** 以預設值為基礎，覆寫指定區塊的欄位。 */
function withSection(key: string, patch: object) {
  return { ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.map((section) => (section.key === key ? { ...section, ...patch } : section)) };
}

describe("首頁設定", () => {
  it("預設值符合自己的規則", () => {
    expect(homepageSchema.parse(DEFAULT_HOMEPAGE)).toEqual(DEFAULT_HOMEPAGE);
  });

  it("尚未設定時使用預設版面", async () => {
    const { useCases, onInvalid } = setup();
    expect(await useCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
    expect(onInvalid).not.toHaveBeenCalled();
  });

  it("舊導覽設定沒有工具箱時補在實戰案例之後，預設關閉", async () => {
    const stored = DEFAULT_HOMEPAGE.navItems.filter(({ key }) => key !== "tools");
    const { useCases, onInvalid } = setup({ sections: DEFAULT_HOMEPAGE.sections, navItems: stored });
    const { navItems } = await useCases.getHomepage();
    expect(navItems.map(({ key }) => key)).toEqual(["blog", "services", "about", "cases", "tools", "contact", "collaboration"]);
    expect(navItems.find(({ key }) => key === "tools")).toEqual({ key: "tools", label: "工具箱", enabled: false });
    expect(homepageSchema.parse({ ...DEFAULT_HOMEPAGE, navItems })).toBeTruthy();
    expect(onInvalid).not.toHaveBeenCalled();
  });

  describe("逐項讀取已儲存的內容", () => {
    const custom = DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, title: `自訂 ${section.key}` })).reverse();
    const customNav = DEFAULT_HOMEPAGE.navItems.map((item) => ({ ...item, label: `選單 ${item.key}` })).reverse();
    const defaultSection = (key: string) => DEFAULT_HOMEPAGE.sections.find((section) => section.key === key);

    it("缺少的項目補在預設順序的前一項之後，其他內容與順序不變", async () => {
      const { useCases, onInvalid } = setup({
        sections: custom.filter(({ key }) => key !== "topics" && key !== "hero"),
        navItems: customNav.filter(({ key }) => key !== "cases"),
      });
      const { sections, navItems } = await useCases.getHomepage();
      expect(sections.map(({ key }) => key)).toEqual(["hero", "life", "about", "cases", "latest", "featured", "topics"]);
      expect(sections.filter(({ key }) => key !== "topics" && key !== "hero")).toEqual(custom.filter(({ key }) => key !== "topics" && key !== "hero"));
      expect(sections.at(-1)).toEqual(defaultSection("topics"));
      expect(navItems.map(({ key }) => key)).toEqual(["collaboration", "contact", "tools", "about", "cases", "services", "blog"]);
      expect(navItems[0].label).toBe("選單 collaboration");
      expect(onInvalid).not.toHaveBeenCalled();
    });

    it.each([
      ["不認得的區塊", [...custom.slice(0, 2), { key: "podcast", title: "新版區塊" }, ...custom.slice(2)], custom, { key: "podcast", reason: "unknown" }],
      ["沒有代號的內容", [null, ...custom], custom, { key: undefined, reason: "unknown" }],
      ["重複的區塊", [...custom, custom[1]], custom.map((item, index) => (index === 1 ? defaultSection("about") : item)), { key: "about", reason: "duplicate" }],
      ["內容無效的區塊", custom.map((item, index) => (index === 0 ? { ...item, count: 99 } : item)), custom.map((item, index) => (index === 0 ? defaultSection("life") : item)), { key: "life", reason: "invalid" }],
    ])("%s只影響該項並回報", async (_name, stored, expected, problem) => {
      const { useCases, onInvalid } = setup({ sections: stored, navItems: customNav });
      expect(await useCases.getHomepage()).toEqual({ sections: expected, navItems: customNav });
      expect(onInvalid.mock.calls).toEqual([[{ part: "sections", ...problem }]]);
    });

    it("整份格式錯誤時只有該部分使用預設", async () => {
      const { useCases, onInvalid } = setup({ sections: custom, navItems: "壞掉的資料" });
      expect(await useCases.getHomepage()).toEqual({ sections: custom, navItems: DEFAULT_HOMEPAGE.navItems });
      expect(onInvalid.mock.calls).toEqual([[{ part: "navItems", reason: "invalid" }]]);
    });

    it("先前版本保存的內容可轉成目前的格式並重新儲存", async () => {
      const { useCases } = setup();
      const upgraded = useCases.upgradeHomepage({ sections: custom.slice(1), navItems: customNav });
      expect(homepageSchema.parse(upgraded)).toEqual(upgraded);
      expect(upgraded.sections).toHaveLength(DEFAULT_HOMEPAGE.sections.length);
    });
  });

  it("儲存調整後的順序、開關與文案", () => {
    const next = withSection("latest", { title: " 近期文章 ", count: 3, enabled: false });
    next.sections.reverse();
    const saved = homepageSchema.parse(next);
    expect(saved.sections.map((section) => section.key)).toEqual(["life", "about", "cases", "latest", "topics", "featured", "hero"]);
    expect(saved.sections[3]).toMatchObject({ title: "近期文章", count: 3, enabled: false });
  });

  it("清空的標題維持空白，不補回預設文案", () => {
    const saved = homepageSchema.parse(withSection("latest", { title: "", links: [] }));
    expect(saved.sections.find((section) => section.key === "latest")).toMatchObject({ title: "", links: [] });
  });

  describe("眉標、貼紙、專用封面與排除精選", () => {
    const postId = "c".padEnd(12, "x");
    const override = { postId, image: "/api/files/abc", imageAlt: "封面說明" };
    const added = ["sticker", "coverOverrides", "excludeFeatured"];
    /** 移除本次新增的欄位，模擬舊版本保存的內容。 */
    const legacy = DEFAULT_HOMEPAGE.sections.map((section) => ({
      ...Object.fromEntries(Object.entries(section).filter(([field]) => !added.includes(field))), title: `舊 ${section.key}`,
    }));

    it("預設沒有貼紙與專用封面，並排除精選", () => {
      for (const section of DEFAULT_HOMEPAGE.sections) {
        expect(section).toMatchObject({ sticker: "", coverOverrides: [], excludeFeatured: true });
      }
    });

    it("舊的首頁設定缺少新欄位時補上預設值，原有內容保留", async () => {
      const { useCases, onInvalid } = setup({ sections: legacy, navItems: DEFAULT_HOMEPAGE.navItems });
      const { sections } = await useCases.getHomepage();
      expect(sections).toEqual(DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, title: `舊 ${section.key}` })));
      expect(onInvalid).not.toHaveBeenCalled();
    });

    it("舊草稿缺少新欄位仍可通過草稿檢查與發布檢查", () => {
      const content = { sections: legacy, navItems: DEFAULT_HOMEPAGE.navItems };
      expect(homepageDraftSchema.parse(content).sections[0]).toMatchObject({ coverOverrides: [], excludeFeatured: true });
      expect(parsePublishableHomepage(content as never).sections[0]).toMatchObject({ sticker: "", coverOverrides: [] });
    });

    it("預覽舊草稿時補齊新欄位", () => {
      const rendered = toRenderableHomepage({ sections: legacy, navItems: DEFAULT_HOMEPAGE.navItems } as never);
      expect(rendered.sections[0]).toMatchObject({ sticker: "", coverOverrides: [], excludeFeatured: true });
    });

    it("保存各區眉標、貼紙、專用封面與排除設定", () => {
      const saved = homepageSchema.parse(withSection("featured", { eyebrow: " 眉標 ", sticker: " 貼紙 ", postIds: [postId], coverOverrides: [override], excludeFeatured: false }));
      expect(saved.sections[1]).toMatchObject({
        eyebrow: "眉標", sticker: "貼紙", coverOverrides: [override], excludeFeatured: false,
      });
    });

    it.each([
      ["缺少替代文字", { ...override, imageAlt: " " }],
      ["站外圖片", { ...override, image: "https://example.com/a.png" }],
      ["沒有圖片", { ...override, image: "" }],
    ])("專用封面%s時不能儲存", (_name, item) => {
      expect(() => homepageSchema.parse(withSection("featured", { postIds: [postId], coverOverrides: [item] }))).toThrow();
    });

    it("貼紙過長時不能儲存", () => {
      expect(() => homepageSchema.parse(withSection("hero", { sticker: "字".repeat(41) }))).toThrow();
    });

    it("草稿可暫缺替代文字，發布時指出是哪一篇封面", () => {
      const content = withSection("featured", { postIds: [postId], coverOverrides: [{ ...override, imageAlt: "" }] });
      expect(homepageDraftSchema.parse(content).sections[1].coverOverrides).toHaveLength(1);
      expect(() => parsePublishableHomepage(content)).toThrow("首頁區塊「編輯精選」專用封面 1 替代文字：請填寫替代文字");
    });

    it.each([
      ["儲存公開設定", async (content: Homepage) => homepageSchema.parse(content)],
      ["發布驗證", async (content: Homepage) => parsePublishableHomepage(content)],
      ["儲存草稿", async (content: Homepage) => homepageDraftSchema.parse(content)],
    ])("%s時移除不在精選清單的專用封面", async (_name, run) => {
      const orphan = { postId: "c".padEnd(12, "y"), image: "/api/files/old", imageAlt: "" };
      const result = await run(withSection("featured", { postIds: [postId], coverOverrides: [orphan, override] }));
      expect(result.sections[1].coverOverrides).toEqual([override]);
    });

    it("預覽略過不是站內圖片的專用封面", () => {
      const rendered = toRenderableHomepage(withSection("featured", {
        coverOverrides: [override, { ...override, image: "https://example.com/a.png" }],
      }));
      expect(rendered.sections[1].coverOverrides).toEqual([override]);
    });
  });

  it("發布時，會顯示的區塊必須有標題；隱藏的區塊與整個留空的主視覺不受限", () => {
    expect(() => parsePublishableHomepage(withSection("latest", { title: " " }))).toThrow("首頁區塊「最新文章」標題：請填寫標題");
    expect(() => parsePublishableHomepage(withSection("hero", { description: "只有描述" }))).toThrow("首頁區塊「主視覺」標題");
    expect(() => parsePublishableHomepage(withSection("latest", { title: "", enabled: false }))).not.toThrow();
    expect(() => parsePublishableHomepage(DEFAULT_HOMEPAGE)).not.toThrow();
  });

  it("新設定的導覽依序為文章總覽、關於我、實戰案例、合作聯絡，合作邀約預設不顯示", () => {
    expect(DEFAULT_HOMEPAGE.navItems.filter((item) => item.enabled).map((item) => [item.key, item.label])).toEqual([
      ["blog", "文章總覽"], ["about", "關於我"], ["cases", "實戰案例"], ["contact", "合作聯絡"],
    ]);
    expect(DEFAULT_HOMEPAGE.navItems.find((item) => item.key === "collaboration")?.enabled).toBe(false);
  });

  it("加入服務項目前儲存的首頁草稿，預覽與發布時補上關閉的服務項目，其他導覽不變", () => {
    const navItems = DEFAULT_HOMEPAGE.navItems.filter(({ key }) => key !== "services").reverse();
    const draft = { ...DEFAULT_HOMEPAGE, navItems };
    for (const result of [parsePublishableHomepage(draft), toRenderableHomepage(draft)]) {
      expect(result.navItems.find(({ key }) => key === "services")).toEqual({ key: "services", label: "服務項目", enabled: false });
      expect(result.navItems.filter(({ key }) => key !== "services")).toEqual(navItems);
    }
  });

  it("已儲存的導覽名稱與順序保持不變", async () => {
    const navItems = [
      { key: "contact", label: "聯絡我", enabled: true }, { key: "collaboration", label: "合作邀約", enabled: true },
      { key: "cases", label: "案例", enabled: false }, { key: "tools", label: "小工具", enabled: true },
      { key: "about", label: "關於", enabled: true }, { key: "blog", label: "文章", enabled: true },
      { key: "services", label: "我的服務", enabled: true },
    ];
    const { useCases } = setup({ sections: DEFAULT_HOMEPAGE.sections, navItems });
    expect((await useCases.getHomepage()).navItems).toEqual(navItems);
  });

  it.each([
    ["區塊重複", { ...DEFAULT_HOMEPAGE, sections: [...DEFAULT_HOMEPAGE.sections.slice(1), DEFAULT_HOMEPAGE.sections[1]] }],
    ["缺少區塊", { ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.slice(1) }],
    ["缺少導覽項目", { ...DEFAULT_HOMEPAGE, navItems: DEFAULT_HOMEPAGE.navItems.slice(1) }],
    ["篇數為 0", withSection("latest", { count: 0 })],
    ["篇數過多", withSection("latest", { count: 13 })],
    ["精選超過三篇", withSection("featured", { postIds: ["c1", "c2", "c3", "c4"].map((id) => id.padEnd(12, "x")) })],
    ["站外圖片", withSection("hero", { image: "https://example.com/a.png" })],
    ["可執行的連結", withSection("hero", { links: [{ label: "點我", href: "javascript:alert(1)" }] })],
    ["以站內路徑偽裝的站外連結", withSection("hero", { links: [{ label: "點我", href: "//example.com" }] })],
    ["反斜線偽裝的站外連結", withSection("hero", { links: [{ label: "點我", href: "/\\example.com" }] })],
    ["沒有文字的連結", withSection("hero", { links: [{ label: " ", href: "/blog" }] })],
  ])("拒絕%s", (_name, payload) => {
    expect(() => homepageSchema.parse(payload)).toThrow();
  });
});

it("草稿差異清單不重複列同名項目", () => {
  const placement = { image: "/api/files/a", alt: "圖", focus: { x: 50, y: 50 } };
  const draft = { ...DEFAULT_HOMEPAGE, placements: { "service:gone-1": placement, "service:gone-2": placement } };
  expect(describeDraftChanges(draft, DEFAULT_HOMEPAGE)).toEqual(["版面圖片「服務圖片」"]);
});
