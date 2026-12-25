import { describe, expect, it } from "vitest";
import { createSiteAppearanceUseCases } from "@/modules/site-appearance/application/use-cases";
import {
  DEFAULT_HOMEPAGE, fillAddedFields, homepageDraftSchema, parsePublishableHomepage, toRenderableHomepage, type Homepage,
} from "@/modules/site-appearance/domain/homepage";

const keys = ({ sections }: Pick<Homepage, "sections">) => sections.map(({ key }) => key);

/** 加入精選案例前儲存的內容：沒有這個區塊，且順序由管理者調整過。 */
const legacy = (): Homepage => {
  const sections = DEFAULT_HOMEPAGE.sections.filter(({ key }) => key !== "cases")
    .map((section) => (section.key === "hero" ? { ...section, title: "原有主視覺" } : section));
  return { ...DEFAULT_HOMEPAGE, sections: [sections[3], ...sections.slice(0, 3), ...sections.slice(4)] };
};
const expected = ["latest", "cases", "hero", "featured", "topics", "about", "life"];

describe("首頁精選案例區塊", () => {
  it("預設位於最新文章之後，未指定案例", () => {
    expect(keys(DEFAULT_HOMEPAGE).indexOf("cases")).toBe(keys(DEFAULT_HOMEPAGE).indexOf("latest") + 1);
    expect(DEFAULT_HOMEPAGE.sections.find(({ key }) => key === "cases")).toMatchObject({ enabled: true, title: "精選案例", caseId: "" });
  });

  it("舊的公開設定與舊版本紀錄逐項讀取時補上，其他內容不變", () => {
    const { upgradeHomepage } = createSiteAppearanceUseCases({ repo: {} as never });

    const upgraded = upgradeHomepage(legacy());

    expect(keys(upgraded)).toEqual(expected);
    expect(upgraded.sections.find(({ key }) => key === "hero")?.title).toBe("原有主視覺");
  });

  it.each([
    ["編輯畫面", (content: Homepage) => fillAddedFields(content)],
    ["草稿預覽", (content: Homepage) => toRenderableHomepage(content)],
    ["發布", (content: Homepage) => parsePublishableHomepage(content)],
  ])("舊草稿在%s時補上區塊", (_name, read) => {
    const result = read(legacy());

    expect(keys(result)).toEqual(expected);
    expect(homepageDraftSchema.safeParse(result).success).toBe(true);
  });

  it("案例識別碼格式不符時不能發布", () => {
    const content = { ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.map((section) => (
      section.key === "cases" ? { ...section, caseId: "不是識別碼" } : section
    )) };

    expect(() => parsePublishableHomepage(content)).toThrow("精選案例");
  });
});
