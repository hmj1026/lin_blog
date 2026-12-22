import { expect, it } from "vitest";
import { postSchema, postApiSchema, importPostSchema } from "@/lib/validations/post.schema";
import { categorySchema } from "@/lib/validations/category.schema";
import { tagSchema } from "@/lib/validations/tag.schema";
import { parseMarkdown, serializePostToMarkdown } from "@/lib/posts/markdown-archive";

const schemas = [postSchema, postApiSchema, importPostSchema, categorySchema, tagSchema];
const fields = { name: "名稱", title: "文章", excerpt: "摘要", content: "內容" };

it.each(["a/b", "a\\b", "a?", "#", ".", "..", "\0", "a\n", "\tb", "\x7f", "a\x85"])("所有寫入入口都拒絕 %j", (slug) => {
  for (const schema of schemas) {
    const result = schema.safeParse({ ...fields, slug });
    expect(result.error?.issues[0].message).toContain("網址代稱");
  }
});

it.each(["中文", "a b+&%", "a.b", "...", "%2f", "大小寫_A"])("保留合法代稱 %j", (slug) => {
  for (const schema of schemas) expect(schema.parse({ ...fields, slug }).slug).toBe(slug);
});

it("Markdown 與 JSON 匯入同樣拒絕不合法路徑", () => {
  const markdown = serializePostToMarkdown({ ...fields, slug: "/舊網址/" });
  expect(importPostSchema.safeParse(parseMarkdown(markdown)).success).toBe(false);
});

it("文章正規化後不可變成上層路徑", () => {
  expect(postApiSchema.safeParse({ ...fields, slug: " .. " }).success).toBe(false);
});

it.each(["categories", "tags"])("JSON 與 Markdown 匯入皆檢查 %s 中的代稱", (key) => {
  const post = { ...fields, slug: "正常文章", [key]: ["合法", "含/斜線"] };
  for (const input of [post, parseMarkdown(serializePostToMarkdown(post))]) {
    expect(importPostSchema.safeParse(input).error?.issues[0].path).toEqual([key, 1]);
  }
});
