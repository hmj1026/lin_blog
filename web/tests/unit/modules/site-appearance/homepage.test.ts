import { describe, expect, it, vi } from "vitest";
import { createSiteAppearanceUseCases } from "@/modules/site-appearance/application/use-cases";
import { DEFAULT_HOMEPAGE, homepageSchema, type Homepage } from "@/modules/site-appearance/domain/homepage";

/** 以記憶體保存首頁設定的假 repository。 */
function setup(stored: { sections: unknown; navItems: unknown } | null = null) {
  const repo = {
    getLayout: vi.fn(async () => null),
    setLayout: vi.fn(async () => undefined),
    getHomepage: vi.fn(async () => stored),
    saveHomepage: vi.fn<(homepage: Homepage) => Promise<void>>(async () => undefined),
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
      expect(sections.map(({ key }) => key)).toEqual(["hero", "life", "about", "latest", "featured", "topics"]);
      expect(sections.filter(({ key }) => key !== "topics" && key !== "hero")).toEqual(custom.filter(({ key }) => key !== "topics" && key !== "hero"));
      expect(sections.at(-1)).toEqual(defaultSection("topics"));
      expect(navItems.map(({ key }) => key)).toEqual(["contact", "collaboration", "about", "cases", "blog"]);
      expect(navItems[0].label).toBe("選單 contact");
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

  it("儲存調整後的順序、開關與文案", async () => {
    const { repo, useCases } = setup();
    const next = withSection("latest", { title: " 近期文章 ", count: 3, enabled: false });
    next.sections.reverse();
    await useCases.updateHomepage(next);
    const saved = repo.saveHomepage.mock.calls[0][0];
    expect(saved.sections.map((section) => section.key)).toEqual(["life", "about", "latest", "topics", "featured", "hero"]);
    expect(saved.sections[2]).toMatchObject({ title: "近期文章", count: 3, enabled: false });
  });

  it("清空的標題維持空白，不補回預設文案", async () => {
    const { repo, useCases } = setup();
    await useCases.updateHomepage(withSection("latest", { title: "", links: [] }));
    expect(repo.saveHomepage.mock.calls[0][0].sections.find((section) => section.key === "latest")).toMatchObject({ title: "", links: [] });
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
  ])("拒絕%s", async (_name, payload) => {
    const { repo, useCases } = setup();
    await expect(useCases.updateHomepage(payload)).rejects.toThrow();
    expect(repo.saveHomepage).not.toHaveBeenCalled();
  });
});
