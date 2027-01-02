import { describe, expect, it } from "vitest";
import { toolPublishProblems } from "@/modules/tools/domain/publish-check";
import { toolSlugError } from "@/modules/tools/domain/slug";

const common = { name: "工具", summary: "說明", whenToUse: "時機", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
const tool = { slug: "my-tool", kind: "CHECKLIST", calculatorKey: null, content: { ...common, items: [{ id: "a", text: "檢查", important: true }] } };
const problems = (input: unknown, slugProblem: string | null = null) => toolPublishProblems(input, slugProblem);

describe("工具代稱", () => {
  it.each(["a", "abc-123", "a".repeat(80)])("接受代稱 %s", (slug) => expect(toolSlugError(slug)).toBeNull());
  it.each(["", " ", "A", "-a", "a-", "a--b", "a_b", "a b", "中文", "a".repeat(81)])("拒絕代稱 %s", (slug) => expect(toolSlugError(slug)).toEqual(expect.any(String)));
});

describe("工具上架檢查", () => {
  it("完整內容可以上架", () => expect(problems(tool)).toEqual([]));
  it.each([["name", " "], ["summary", " "]])("共用必填欄位 %s 空白時指出欄位", (field, value) => {
    expect(problems({ ...tool, content: { ...tool.content, [field]: value } })).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
  });
  it("指出格式錯誤與已被使用的代稱", () => {
    expect(problems({ ...tool, slug: "Bad slug" })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "slug" })]));
    expect(problems(tool, "代稱已被使用")).toEqual(expect.arrayContaining([{ field: "slug", message: "代稱已被使用" }]));
  });
  it("清單不能空白，逐項指出空白項目的位置", () => {
    expect(problems({ ...tool, content: { ...tool.content, items: [] } })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "items" })]));
    const result = problems({ ...tool, content: { ...tool.content, items: [tool.content.items[0], { id: "b", text: " ", important: false }] } });
    expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ field: "items.1.text", message: expect.stringMatching(/2/) })]));
  });
  it("指令不能空白，逐項指出缺少標題與內容的位置", () => {
    const content = { ...common, prompts: [] };
    expect(problems({ ...tool, kind: "PROMPTS", content })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "prompts" })]));
    const result = problems({ ...tool, kind: "PROMPTS", content: { ...content, prompts: [{ id: "a", title: "好", when: "", text: "好" }, { id: "b", title: " ", when: "", text: "" }] } });
    expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ field: "prompts.1.title", message: expect.stringMatching(/2/) }), expect.objectContaining({ field: "prompts.1.text", message: expect.stringMatching(/2/) })]));
  });
  it("圖文說明需要可顯示文字或圖片", () => {
    expect(problems({ ...tool, kind: "ARTICLE", content: { ...common, html: "<script>文字</script><p> </p>" } })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "html" })]));
    expect(problems({ ...tool, kind: "ARTICLE", content: { ...common, html: '<img src="/image.png">' } })).toEqual([]);
  });
  it("下載需要說明與 HTTPS 連結", () => {
    expect(problems({ ...tool, kind: "DOWNLOAD", content: { ...common, text: " ", url: "http://example.com" } })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "text" }), expect.objectContaining({ field: "url" })]));
  });
  it("試算器預設值必須符合欄位宣告", () => {
    expect(problems({ ...tool, kind: "CALCULATOR", calculatorKey: "ad-budget", content: { ...common, defaults: { deals: 0, closeRate: 101, inquiryRate: 3, costPerClick: 12 } } })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "defaults.deals" }), expect.objectContaining({ field: "defaults.closeRate" })]));
  });
  it("任何文字的待補標記皆指出對應欄位", () => {
    const result = problems({ ...tool, content: { ...tool.content, whenToUse: "【待補】", items: [{ id: "a", text: "【待補】", important: false }] } });
    expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ field: "whenToUse" }), expect.objectContaining({ field: "items.0.text" })]));
    expect(problems({ ...tool, kind: "ARTICLE", content: { ...common, html: "<p>【待<b>補】</b></p>" } })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "html" })]));
  });
});

it("上架圖片允許空白及站內圖片，拒絕外部圖片", () => {
  expect(problems({ ...tool, content: { ...tool.content, ogImage: "" } })).toEqual([]);
  expect(problems({ ...tool, content: { ...tool.content, ogImage: "/api/files/example" } })).toEqual([]);
  expect(problems({ ...tool, content: { ...tool.content, ogImage: "https://example.com/image.png" } })).toEqual(expect.arrayContaining([expect.objectContaining({ field: "ogImage" })]));
});
