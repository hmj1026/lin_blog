import { describe, expect, it, vi } from "vitest";
import { toolContentSchema, parseToolContent } from "@/modules/tools/domain/content";

const common = { name: "工具", summary: "說明", whenToUse: "時機", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
const checklist = { ...common, items: [{ id: "a", text: "項目", important: true }] };
const prompts = { ...common, prompts: [{ id: "a", title: "標題", when: "時機", text: "內容" }] };
const valid = (kind: string, content: unknown, calculatorKey: string | null = null) => toolContentSchema.safeParse({ kind, calculatorKey, content }).success;

describe("工具內容結構", () => {
  it.each([
    ["CHECKLIST", checklist, null], ["PROMPTS", prompts, null], ["ARTICLE", { ...common, html: "<p>內容</p>" }, null],
    ["DOWNLOAD", { ...common, text: "下載", url: "https://example.com" }, null], ["CALCULATOR", { ...common, defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } }, "ad-budget"],
  ])("接受 %s 的內容", (kind, content, key) => expect(valid(kind, content, key)).toBe(true));
  it("未知類型與未知試算器不會讓列表讀取失敗", () => {
    const records = [{ kind: "CHECKLIST", calculatorKey: null, content: checklist }, { kind: "FUTURE", calculatorKey: null, content: {} }, { kind: "CALCULATOR", calculatorKey: "future", content: {} }];
    expect(records.map(parseToolContent)).toEqual([expect.objectContaining({ kind: "CHECKLIST" }), null, null]);
  });
  it.each([["name", 80], ["summary", 300], ["whenToUse", 300], ["seoTitle", 100], ["seoDescription", 300]])("共用欄位 %s 的長度上限為 %i", (field, limit) => {
    expect(valid("CHECKLIST", { ...checklist, [field]: "字".repeat(limit) })).toBe(true);
    expect(valid("CHECKLIST", { ...checklist, [field]: "字".repeat(limit + 1) })).toBe(false);
  });
  it("清單數量、文字長度與固定識別碼受到限制", () => {
    const item = (index: number) => ({ id: String(index), text: "字".repeat(160), important: false });
    expect(valid("CHECKLIST", { ...checklist, items: Array.from({ length: 50 }, (_, i) => item(i)) })).toBe(true);
    expect(valid("CHECKLIST", { ...checklist, items: Array.from({ length: 51 }, (_, i) => item(i)) })).toBe(false);
    expect(valid("CHECKLIST", { ...checklist, items: [{ ...item(0), text: "字".repeat(161) }] })).toBe(false);
    expect(valid("CHECKLIST", { ...checklist, items: [item(0), item(0)] })).toBe(false);
  });
  it("指令數量、欄位長度與固定識別碼受到限制", () => {
    const prompt = (index: number) => ({ id: String(index), title: "字".repeat(80), when: "字".repeat(160), text: "字".repeat(4_000) });
    expect(valid("PROMPTS", { ...prompts, prompts: Array.from({ length: 30 }, (_, i) => prompt(i)) })).toBe(true);
    expect(valid("PROMPTS", { ...prompts, prompts: Array.from({ length: 31 }, (_, i) => prompt(i)) })).toBe(false);
    for (const [field, limit] of [["title", 80], ["when", 160], ["text", 4_000]] as const) {
      expect(valid("PROMPTS", { ...prompts, prompts: [{ ...prompt(0), [field]: "字".repeat(limit + 1) }] })).toBe(false);
    }
    expect(valid("PROMPTS", { ...prompts, prompts: [prompt(0), prompt(0)] })).toBe(false);
  });
  it.each([["text", 1_000], ["url", 2_000]])("下載欄位 %s 的長度上限為 %i", (field, limit) => {
    const content = { ...common, text: "說明", url: "https://example.com" };
    expect(valid("DOWNLOAD", { ...content, [field]: "a".repeat(limit) })).toBe(true);
    expect(valid("DOWNLOAD", { ...content, [field]: "a".repeat(limit + 1) })).toBe(false);
  });
  it("瀏覽器入口可載入且不載入伺服器專用模組", async () => {
    vi.resetModules();
    vi.doMock("server-only", () => { throw new Error("載入伺服器程式"); });
    try { expect(await import("@/modules/tools/client")).toBeDefined(); } finally { vi.doUnmock("server-only"); }
  });
});

it("內容超過上限時提供中文驗證訊息", () => {
  const result = toolContentSchema.safeParse({ kind: "CHECKLIST", calculatorKey: null, content: { ...checklist, name: "字".repeat(81) } });
  expect(result.success).toBe(false);
  if (!result.success) expect(result.error.issues[0].message).toBe("名稱最多 80 個字");
});

it("預設值只接受對應試算器的宣告欄位", () => {
  expect(valid("CALCULATOR", { ...common, defaults: { deals: 20, revenue: 30 } }, "ad-budget")).toBe(false);
  expect(valid("CALCULATOR", { ...common, defaults: { adSpend: 20, deals: 30 } }, "ad-performance")).toBe(false);
});

it.each([
  ["清單識別碼", (value: string) => valid("CHECKLIST", { ...checklist, items: [{ ...checklist.items[0], id: value }] }), 100],
  ["指令識別碼", (value: string) => valid("PROMPTS", { ...prompts, prompts: [{ ...prompts.prompts[0], id: value }] }), 100],
  ["文章識別碼", (value: string) => valid("CHECKLIST", { ...checklist, next: { type: "post", postId: value } }), 100],
  ["圖片", (value: string) => valid("CHECKLIST", { ...checklist, ogImage: value }), 2_000],
  ["預設字串", (value: string) => valid("CALCULATOR", { ...common, defaults: { deals: value } }, "ad-budget"), 100],
] as const)("%s 長度受限制", (_name, check, limit) => {
  expect(check("a".repeat(limit))).toBe(true);
  expect(check("a".repeat(limit + 1))).toBe(false);
});

it("瀏覽器入口不載入資料庫模組", async () => {
  vi.resetModules();
  vi.doMock("@/lib/db", () => { throw new Error("載入資料庫"); });
  try { expect(await import("@/modules/tools/client")).toBeDefined(); } finally { vi.doUnmock("@/lib/db"); }
});
