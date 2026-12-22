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

  it.each([
    ["區塊", { sections: [{ key: "hero" }], navItems: null }],
    ["導覽", { sections: null, navItems: "壞掉的資料" }],
  ])("儲存的%s無效時，只有該部分改用預設值並回報", async (_name, stored) => {
    const { useCases, onInvalid } = setup(stored);
    expect(await useCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
    expect(onInvalid).toHaveBeenCalledTimes(1);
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
