import { describe, expect, it } from "vitest";
import { aboutContentSchema } from "@/lib/validations/site-setting.schema";

const base = { aboutAllowRawHtml: false, aboutShowRawHtmlToc: false };
const parse = (extra: object) => aboutContentSchema.safeParse({ ...base, ...extra });

describe("關於我 SEO 欄位驗證", () => {
  it("未帶新欄位時不補值，保留目前內容", () => {
    const result = aboutContentSchema.parse(base);
    expect(Object.keys(result).filter((key) => /Seo|HideTitle/.test(key))).toEqual([]);
  });

  it("去除頭尾空白，空字串視為未填", () => {
    expect(aboutContentSchema.parse({ ...base, aboutSeoTitle: "  標題  ", aboutSeoDescription: "   " }))
      .toMatchObject({ aboutSeoTitle: "標題", aboutSeoDescription: null });
  });

  it.each([["aboutSeoTitle", 100], ["aboutSeoDescription", 300]] as const)("%s 最多 %i 字", (field, max) => {
    expect(parse({ [field]: "字".repeat(max) }).success).toBe(true);
    const result = parse({ [field]: "字".repeat(max + 1) });
    expect(result.error?.issues[0].message).toContain(`最多 ${max} 字`);
  });

  it.each(["甲\n乙", "甲\t乙", "甲\u0000乙", "甲\u007f乙", "甲\u0085乙"])("拒絕控制字元 %j", (value) => {
    for (const field of ["aboutSeoTitle", "aboutSeoDescription"]) {
      expect(parse({ [field]: value }).error?.issues[0].message).toContain("控制字元");
    }
  });

  it("隱藏標題區須為布林值", () => {
    expect(parse({ aboutHideTitle: "true" }).success).toBe(false);
  });
});
