import { describe, expect, it } from "vitest";
import { aboutContentSchema } from "@/lib/validations/site-setting.schema";
import { parseAboutDraft, parsePublishableAbout } from "@/modules/site-settings/application/about-draft";

const base = { aboutTitle: "關於", aboutContent: "<p>內容</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false };
const portrait = { aboutPortrait: "/api/files/a", aboutPortraitAlt: "站長" };
const message = (extra: object) => aboutContentSchema.safeParse({ ...base, ...extra }).error?.issues[0].message;

describe("關於我摘要與人物圖片驗證", () => {
  it("未帶時不補值，空白視為未填", () => {
    expect(Object.keys(aboutContentSchema.parse(base)).sort()).toEqual(Object.keys(base).sort());
    expect(aboutContentSchema.parse({ ...base, aboutExcerpt: "  ", aboutPortrait: "", aboutPortraitAlt: " " }))
      .toMatchObject({ aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null });
  });

  it("摘要可換行，最多 300 字；替代文字最多 120 字", () => {
    expect(message({ aboutExcerpt: `甲\n${"字".repeat(298)}` })).toBeUndefined();
    expect(message({ aboutExcerpt: "字".repeat(301) })).toBe("摘要最多 300 字");
    expect(message({ ...portrait, aboutPortraitAlt: "字".repeat(121) })).toBe("人物圖片替代文字最多 120 字");
  });

  it.each(["https://evil.example/a.png", "//evil.example/a.png", "data:image/png,x"])("拒絕站外圖片 %s", (aboutPortrait) => {
    expect(message({ ...portrait, aboutPortrait })).toContain("站內");
  });

  it.each(["aboutPortrait", "aboutPortraitAlt"] as const)("只帶 %s 時拒絕，避免與目前公開的另一欄湊成沒有替代文字的圖片", (field) => {
    expect(message({ [field]: portrait[field] })).toBe("人物圖片與替代文字須一起提供");
  });

  it("有圖片沒有替代文字時可存草稿，不可發布；沒有圖片則不要求", () => {
    const missing = parseAboutDraft({ ...base, ...portrait, aboutPortraitAlt: "" });
    expect(() => parsePublishableAbout(missing)).toThrow("人物圖片替代文字：請填寫替代文字");
    expect(parsePublishableAbout({ ...base, ...portrait })).toMatchObject(portrait);
    expect(parsePublishableAbout({ ...base, aboutPortrait: null, aboutPortraitAlt: null })).toMatchObject({ aboutPortrait: null });
  });
});
