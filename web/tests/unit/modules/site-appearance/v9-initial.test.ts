import { describe, expect, it } from "vitest";
import { DEFAULT_HOMEPAGE, homepageDraftSchema, parsePublishableHomepage, type Homepage, type HomeSection } from "@/modules/site-appearance/domain/homepage";
import { suggestV9Homepage } from "@/modules/site-appearance/domain/v9-initial";

const withSection = (key: string, patch: Partial<HomeSection>): Homepage => ({
  ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.map((section) => (section.key === key ? { ...section, ...patch } : section)),
});
const find = (homepage: Homepage, key: string) => homepage.sections.find((section) => section.key === key)!;

describe("V9 初始內容", () => {
  it("可以直接存成草稿並發布，不含圖片，也不改動傳入的內容", () => {
    const before = structuredClone(DEFAULT_HOMEPAGE);
    const suggested = suggestV9Homepage(DEFAULT_HOMEPAGE);
    expect(DEFAULT_HOMEPAGE).toEqual(before);
    expect(suggested.layout).toBe("V9");
    expect(suggested).not.toHaveProperty("placements");
    expect(() => homepageDraftSchema.parse(suggested)).not.toThrow();
    expect(() => parsePublishableHomepage(suggested)).not.toThrow();
  });

  it("只補空白的欄位，既有的標題、說明與連結都保留", () => {
    const link = { label: "看看", href: "/blog" };
    const titled = find(suggestV9Homepage(withSection("hero", { title: "現有標題", links: [link] })), "hero");
    expect(titled).toMatchObject({ title: "現有標題", links: [link] });
    expect(titled.description).toContain("從真實工作出發");
    const described = find(suggestV9Homepage(withSection("hero", { title: " ", description: "現有說明", links: [link] })), "hero");
    expect(described).toMatchObject({ title: "讓知識成為靈感，\n讓靈感成為行動。", description: "現有說明", links: [link] });
    // 預設的「關於」沒有標題但有兩個連結
    const suggested = suggestV9Homepage(DEFAULT_HOMEPAGE);
    expect(find(suggested, "about")).toMatchObject({ title: "嗨，我是 Sing。", links: find(DEFAULT_HOMEPAGE, "about").links });
    expect(suggested.sectionExtras).toMatchObject({
      services: { title: "我能幫你處理的事" }, cta: { title: "有想解決的行銷問題嗎？", links: [{ label: "聊聊你的情況", href: "/contact" }] },
    });
  });

  it("已有的 V9 編排與區塊內容不覆蓋", () => {
    const first = suggestV9Homepage(DEFAULT_HOMEPAGE);
    const extras = first.sectionExtras!;
    const edited = { ...first, sectionExtras: {
      cta: { ...extras.cta!, title: "改過" },
      services: { ...extras.services!, title: "", description: "自訂說明", serviceIds: ["seo"] },
    } };
    expect(suggestV9Homepage(edited).sectionExtras).toMatchObject({
      cta: { title: "改過" }, services: { title: "我能幫你處理的事", description: "自訂說明", serviceIds: ["seo"] },
    });
  });

  it("合作聯絡頁標為「合作邀約」，不與合作邀約頁同時列在導覽", () => {
    const { navItems } = suggestV9Homepage(DEFAULT_HOMEPAGE);
    expect(navItems.find(({ key }) => key === "contact")).toMatchObject({ label: "合作邀約", enabled: true });
    expect(navItems.find(({ key }) => key === "collaboration")?.enabled).toBe(false);
  });
});
