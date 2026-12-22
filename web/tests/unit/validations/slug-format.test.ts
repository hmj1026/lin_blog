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

it.each(["", "   ", "\u3000", " . ", " .. "])("所有寫入入口都拒絕去除首尾空白後不合法的 %j", (slug) => {
  for (const schema of schemas) {
    const result = schema.safeParse({ ...fields, slug });
    expect(result.error?.issues[0].message).toContain("網址代稱");
  }
});

it.each([categorySchema, tagSchema])("分類與標籤儲存去除首尾空白的代稱", (schema) => {
  expect(schema.parse({ ...fields, slug: " foo " }).slug).toBe("foo");
});

it("匯入檔的分類與標籤陣列只驗證，不改寫內容", () => {
  const post = { ...fields, slug: "正常文章", categories: [" foo "], tags: [" bar "] };
  expect(importPostSchema.parse(post)).toMatchObject({ categories: [" foo "], tags: [" bar "] });
  expect(importPostSchema.safeParse({ ...post, categories: ["   "] }).success).toBe(false);
});

it.each(["categories", "tags"])("JSON 與 Markdown 匯入皆檢查 %s 中的代稱", (key) => {
  const post = { ...fields, slug: "正常文章", [key]: ["合法", "含/斜線"] };
  for (const input of [post, parseMarkdown(serializePostToMarkdown(post))]) {
    expect(importPostSchema.safeParse(input).error?.issues[0].path).toEqual([key, 1]);
  }
});
