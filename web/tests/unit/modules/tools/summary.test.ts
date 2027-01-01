import { describe, expect, it } from "vitest";
import { summarizeToolContent, toolName } from "@/modules/tools/client";

describe("工具列表摘要", () => {
  it.each([
    ["CHECKLIST", { items: [{}, {}] }, "2 個項目"],
    ["PROMPTS", { prompts: [{}] }, "1 組指令"],
    ["ARTICLE", { html: "<h2>開始之前</h2> <p>先確認目標</p>" }, "開始之前 先確認目標"],
    ["ARTICLE", { html: '<img src="/api/files/a">' }, "只有圖片"],
    ["ARTICLE", { html: `<p>${"字".repeat(50)}</p>` }, `${"字".repeat(40)}…`],
    ["ARTICLE", { html: "" }, "尚無內容"],
    ["DOWNLOAD", { url: "https://example.com/a" }, "下載連結：https://example.com/a"],
    ["DOWNLOAD", { url: "" }, "尚未設定下載連結"],
    ["CALCULATOR", { defaults: { adSpend: 30000, revenue: 120000, grossMarginRate: "" } }, "預設數字 2 項"],
    ["CALCULATOR", {}, "尚無預設數字"],
    ["未知", null, "未知類型"],
  ])("%s 顯示 %#", (kind, content, expected) => {
    expect(summarizeToolContent(kind, content)).toBe(expected);
  });

  it("沒有名稱時用固定稱呼", () => {
    expect(toolName({ name: "清單" })).toBe("清單");
    expect(toolName({ name: "" })).toBe("未命名工具");
    expect(toolName(null)).toBe("未命名工具");
  });
});
