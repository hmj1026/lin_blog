import { describe, expect, it } from "vitest";
import { mediaMetadataSchema } from "@/lib/validations/media.schema";
import { importPostSchema, postApiSchema, postSchema } from "@/lib/validations/post.schema";

const post = { slug: "p", title: "t", excerpt: "e", content: "c" };
const CONTROL = ["a\u0000b", "a\tb", "a\nb", "a\rb", "a\u001bb", "a\u007fb", "a\u0085b"];

describe("替代文字拒絕控制字元", () => {
  it.each(CONTROL)("%j", (value) => {
    expect(mediaMetadataSchema.safeParse({ altText: value }).success).toBe(false);
    for (const schema of [postSchema, postApiSchema, importPostSchema]) {
      expect(schema.safeParse({ ...post, coverImageAlt: value }).success).toBe(false);
    }
  });

  it("一般文字與表情符號可通過", () => {
    expect(mediaMetadataSchema.parse({ altText: "山景 \u{1F304}" })).toEqual({ altText: "山景 \u{1F304}" });
  });
});

describe("圖片說明只放行 Tab 與換行", () => {
  it("Tab、CR、LF 可通過", () => {
    expect(mediaMetadataSchema.parse({ caption: "一\t二\r\n三" })).toEqual({ caption: "一\t二\r\n三" });
  });

  it.each(["a\u0000b", "a\u000bb", "a\u001bb", "a\u007fb", "a\u0085b"])("拒絕 %j", (value) => {
    expect(mediaMetadataSchema.safeParse({ caption: value }).success).toBe(false);
  });
});
