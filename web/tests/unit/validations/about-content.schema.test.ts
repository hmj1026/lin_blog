import { describe, it, expect } from "vitest";
import { aboutContentSchema } from "@/lib/validations/site-setting.schema";

describe("aboutContentSchema", () => {
  it("有效 payload 可通過解析", () => {
    const result = aboutContentSchema.safeParse({
      aboutTitle: "關於我",
      aboutContent: "<p>hi</p>",
      aboutAllowRawHtml: false,
      aboutShowRawHtmlToc: false,
    });

    expect(result.success).toBe(true);
  });

  it("aboutTitle / aboutContent 為 nullish 或省略時仍可通過", () => {
    const nullResult = aboutContentSchema.safeParse({
      aboutTitle: null,
      aboutContent: null,
      aboutAllowRawHtml: false,
      aboutShowRawHtmlToc: false,
    });
    expect(nullResult.success).toBe(true);

    const omittedResult = aboutContentSchema.safeParse({
      aboutAllowRawHtml: true,
      aboutShowRawHtmlToc: true,
    });
    expect(omittedResult.success).toBe(true);
  });

  it.each([
    { name: "aboutAllowRawHtml 缺少", input: { aboutShowRawHtmlToc: false } },
    { name: "aboutShowRawHtmlToc 缺少", input: { aboutAllowRawHtml: false } },
    { name: "aboutAllowRawHtml 非 boolean", input: { aboutAllowRawHtml: "yes", aboutShowRawHtmlToc: false } },
    { name: "aboutShowRawHtmlToc 非 boolean", input: { aboutAllowRawHtml: false, aboutShowRawHtmlToc: "no" } },
  ])("$name 時驗證失敗", ({ input }) => {
    const result = aboutContentSchema.safeParse({
      aboutTitle: "關於我",
      aboutContent: "<p>hi</p>",
      ...input,
    });

    expect(result.success).toBe(false);
  });
});
