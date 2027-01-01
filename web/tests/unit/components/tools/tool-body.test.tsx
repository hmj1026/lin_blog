import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToolBody } from "@/components/tools/tool-body";
import { toPublicTool } from "@/modules/tools/client";

const base = { name: "工具", summary: "說明", whenToUse: "使用時", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
function tool(kind: string, content: object, calculatorKey: string | null = null) {
  return toPublicTool({ slug: "test", kind, calculatorKey, content: { ...base, ...content } })!;
}

describe("工具本體", () => {
  it("試算結果先顯示主要數值並分開判讀", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12, grossProfitPerDeal: 3000 } }, "ad-budget")} html={null} />);
    expect(html).toMatch(/tool-result-primary[\s\S]*每月廣告費[\s\S]*32,000 元[\s\S]*需要的詢問/);
    expect(html).toMatch(/<p class="tool-result-verdict">每筆成交/);
  });
  it("指令使用時機有標籤，空白時省略，內容獨立成區塊", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "指令一", when: "使用", text: "第一行\n第二行" }, { id: "b", title: "指令二", when: "", text: "全文" }] })} html={null} />);
    expect(html).toContain("什麼時候用：使用");
    expect(html.match(/什麼時候用：/g)).toHaveLength(1);
    expect(html).toContain('class="tool-prompt-text tool-preserve-text"');
  });
  it("清單完成度和未完成標題各有樣式標記", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("CHECKLIST", { items: [{ id: "a", text: "事項", important: false }] })} html={null} />);
    expect(html).toContain('class="tool-checklist-progress"');
    expect(html).toContain('class="tool-checklist-reminders"');
  });
  it("伺服器輸出預設結果並停用輸入", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } }, "ad-budget")} html={null} />);
    expect(html).toContain("32,000");
    expect(html).toContain("disabled");
  });
  it("無效數字不顯示舊結果", () => {
    render(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } }, "ad-budget")} html={null} />);
    fireEvent.change(screen.getByLabelText(/每月想成交幾筆/), { target: { value: "0" } });
    expect(screen.queryByText(/32,000/)).toBeNull();
    expect(screen.getByLabelText(/每月想成交幾筆/).getAttribute("aria-invalid")).toBe("true");
  });
  it("勾選後更新完成度", () => {
    render(<ToolBody tool={tool("CHECKLIST", { items: [{ id: "a", text: "重要事項", important: true }, { id: "b", text: "一般事項", important: false }] })} html={null} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /重要事項/ }));
    expect(screen.getByText(/67%/)).toBeTruthy();
  });
  it("複製指令保留換行", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "指令", when: "使用", text: "第一行\n第二行" }] })} html={null} />);
    fireEvent.click(screen.getByRole("button", { name: /複製/ }));
    expect(writeText).toHaveBeenCalledWith("第一行\n第二行");
  });
  it("無法複製時提示手動選取", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    render(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "指令", when: "使用", text: "全文" }] })} html={null} />);
    fireEvent.click(screen.getByRole("button", { name: /複製/ }));
    await waitFor(() => expect(screen.getByText(/手動選取/)).toBeTruthy());
  });
  it("伺服器輸出清單和指令全文，控制項停用", () => {
    const list = renderToStaticMarkup(<ToolBody tool={tool("CHECKLIST", { items: [{ id: "a", text: "重要事項", important: true }] })} html={null} />);
    const prompts = renderToStaticMarkup(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "指令", when: "使用", text: "第一行\n第二行" }] })} html={null} />);
    expect(list).toContain("重要事項");
    expect(list).toContain("disabled");
    expect(prompts).toContain("第一行\n第二行");
    expect(prompts).toContain("disabled");
  });

});

it("清單完成後顯示全部完成", () => {
  render(<ToolBody tool={tool("CHECKLIST", { items: [{ id: "a", text: "事項", important: false }] })} html={null} />);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText("全部檢查完了。可以繼續下一步。")).toBeTruthy();
  expect(screen.queryByText("尚未完成")).toBeNull();
});

it("毛利判讀為完整句子", () => {
  render(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12, grossProfitPerDeal: 3000 } }, "ad-budget")} html={null} />);
  expect(screen.getByText(/每筆成交扣掉廣告費後，還剩/)).toBeTruthy();
});

it("複製結果顯示在對應指令旁", async () => {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  render(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "第一則", when: "使用", text: "內容一" }, { id: "b", title: "第二則", when: "使用", text: "內容二" }] })} html={null} />);
  fireEvent.click(screen.getAllByRole("button", { name: "複製指令" })[1]);
  await waitFor(() => expect(screen.getByText("已複製指令。").closest("section")?.textContent).toContain("第二則"));
});

it.each([
  [1000, "每筆成交扣掉廣告費後，虧 600 元。"],
  [1600, "每筆成交扣掉廣告費後，剛好兩平。"],
])("毛利為 %i 時顯示完整判讀", (grossProfitPerDeal, expected) => {
  render(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12, grossProfitPerDeal } }, "ad-budget")} html={null} />);
  expect(screen.getByText(expected)).toBeTruthy();
});

it("圖文說明使用文章內文樣式並保留圖片與圖說", () => {
  const article = tool("ARTICLE", { html: "<p>內容</p>" });
  const html = renderToStaticMarkup(<ToolBody tool={article} html={'<figure><picture><source media="(max-width: 640px)" srcSet="/mobile.webp" /><img src="/desktop.webp" alt="圖" /></picture><figcaption>圖說</figcaption></figure>'} />);
  expect(html).toContain("tool-article");
  expect(html).not.toContain("v9-art");
  expect(html).toContain("mobile.webp");
  expect(html).toContain("圖說");
});
