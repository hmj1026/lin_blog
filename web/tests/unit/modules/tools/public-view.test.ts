import { describe, expect, it } from "vitest";
import { toPublicTool } from "@/modules/tools/domain/public-view";

const common = { name: "預算", summary: "估算費用", whenToUse: "規劃時", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };

describe("公開工具資料", () => {
  it("解析工具並用共用公式計算預覽", () => {
    const tool = toPublicTool({ slug: "budget", kind: "CALCULATOR", calculatorKey: "ad-budget", content: { ...common, defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } } });
    expect(tool?.preview).toEqual({
      label: "預估每月廣告費", value: "32,000", unit: "元",
      rows: [{ label: "需要的點擊", value: "2,667 次" }, { label: "需要的詢問", value: "80 筆" }],
    });
  });
  it("略過不安全的下載連結", () => {
    expect(toPublicTool({ slug: "bad", kind: "DOWNLOAD", calculatorKey: null, content: { ...common, text: "下載", url: "javascript:alert(1)" } })).toBeNull();
  });
  it("略過未知類型與格式錯誤的內容", () => {
    expect(toPublicTool({ slug: "bad", kind: "UNKNOWN", calculatorKey: null, content: {} })).toBeNull();
  });
});

describe("卡片預覽", () => {
  const preview = (kind: string, content: object, calculatorKey: string | null = null) =>
    toPublicTool({ slug: "demo", kind, calculatorKey, content: { ...common, ...content } })?.preview;

  it("成效試算的主要結果是扣掉廣告費後的毛利", () => {
    expect(preview("CALCULATOR", { defaults: { adSpend: 30000, revenue: 120000, grossMarginRate: 45 } }, "ad-performance")).toEqual({
      label: "扣掉廣告費後的毛利", value: "24,000", unit: "元",
      rows: [{ label: "目前 ROAS", value: "4.00" }, { label: "損益兩平 ROAS", value: "2.22" }],
    });
  });
  it("清單與指令取前四項", () => {
    const items = [1, 2, 3, 4, 5].map((i) => ({ id: `${i}`, text: `項目${i}`, important: false }));
    expect(preview("CHECKLIST", { items })).toEqual({ items: ["項目1", "項目2", "項目3", "項目4"] });
    const prompts = [1, 2, 3, 4, 5].map((i) => ({ id: `${i}`, title: `指令${i}`, when: "", text: "全文" }));
    expect(preview("PROMPTS", { prompts })).toEqual({ lines: ["指令1", "指令2", "指令3", "指令4"] });
  });
  it("圖文說明與下載模板取內容開頭數行，不重複介紹", () => {
    expect(preview("ARTICLE", { html: "<h2>第一步</h2><p>整理<strong>筆記</strong></p><p></p><ul><li>排程</li><li>發布</li><li>檢討</li></ul>" }))
      .toEqual({ lines: ["第一步", "整理筆記", "排程", "發布"] });
    expect(preview("DOWNLOAD", { text: "下載後複製。\n\n每週填一次。", url: "https://example.com/a" }))
      .toEqual({ lines: ["下載後複製。", "每週填一次。"] });
  });
});
