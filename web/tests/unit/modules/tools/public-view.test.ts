import { describe, expect, it } from "vitest";
import { toPublicTool } from "@/modules/tools/domain/public-view";

const common = { name: "預算", summary: "估算費用", whenToUse: "規劃時", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };

describe("公開工具資料", () => {
  it("解析工具並用共用公式計算預覽", () => {
    const tool = toPublicTool({ slug: "budget", kind: "CALCULATOR", calculatorKey: "ad-budget", content: { ...common, defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } } });
    expect(tool?.preview).toEqual({ label: "每月廣告費", value: "32,000 元" });
  });
  it("略過不安全的下載連結", () => {
    expect(toPublicTool({ slug: "bad", kind: "DOWNLOAD", calculatorKey: null, content: { ...common, text: "下載", url: "javascript:alert(1)" } })).toBeNull();
  });
  it("略過未知類型與格式錯誤的內容", () => {
    expect(toPublicTool({ slug: "bad", kind: "UNKNOWN", calculatorKey: null, content: {} })).toBeNull();
  });
});
