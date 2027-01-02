import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToolBody } from "@/components/tools/tool-body";
import { toPublicTool } from "@/modules/tools/client";

// next/dynamic 在 vitest 不會同步載入，換成本體元件
vi.mock("@/components/tools/interactive-loaders", async () => ({
  Calculator: (await import("@/components/tools/calculator")).Calculator,
  Checklist: (await import("@/components/tools/checklist")).Checklist,
  PromptLibrary: (await import("@/components/tools/prompt-library")).PromptLibrary,
}));

const budget = { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 };
const budgetTool = (defaults: object = budget) => tool("CALCULATOR", { defaults }, "ad-budget");
const liveRegion = (container: HTMLElement) => container.querySelector('[aria-live="polite"][aria-atomic="true"]')!;
const serverDom = (html: string) => new DOMParser().parseFromString(html, "text/html");

const base = { name: "工具", summary: "說明", whenToUse: "使用時", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
function tool(kind: string, content: object, calculatorKey: string | null = null) {
  return toPublicTool({ slug: "test", kind, calculatorKey, content: { ...base, ...content } })!;
}

describe("工具本體", () => {
  it("試算結果先顯示主要數值並分開判讀", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12, grossProfitPerDeal: 3000 } }, "ad-budget")} html={null} />);
    expect(html).toMatch(/tool-result-primary[\s\S]*預估每月廣告費[\s\S]*32,000 元[\s\S]*需要的點擊[\s\S]*2,667 次[\s\S]*需要的詢問[\s\S]*80 筆[\s\S]*每筆成交的廣告費[\s\S]*1,600 元/);
    expect(html).toMatch(/<p class="tool-verdict">每筆成交/);
  });
  it("指令使用時機有標籤，空白時省略，內容獨立成區塊", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "指令一", when: "使用", text: "第一行\n第二行" }, { id: "b", title: "指令二", when: "", text: "全文" }] })} html={null} />);
    expect(html).toContain("什麼時候用：使用");
    expect(html.match(/什麼時候用：/g)).toHaveLength(1);
    expect(html).toContain('class="tool-prompt-text tool-preserve-text"');
  });
  it("清單完成度和未完成標題各有樣式標記", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("CHECKLIST", { items: [{ id: "a", text: "事項", important: false }] })} html={null} />);
    expect(html).toContain('class="tool-result-primary"');
    expect(html).toContain('class="tool-reminders-title"');
  });
  it("伺服器輸出預設結果並停用輸入", () => {
    const html = renderToStaticMarkup(<ToolBody tool={tool("CALCULATOR", { defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } }, "ad-budget")} html={null} />);
    const dom = serverDom(html);
    expect(dom.querySelector(".tool-result-primary")?.textContent).toContain("32,000 元");
    const inputs = [...dom.querySelectorAll("input")];
    expect(inputs.map((input) => input.getAttribute("value"))).toEqual(["20", "25", "3", "12", ""]);
    expect([...inputs, ...dom.querySelectorAll("button")].every((control) => control.hasAttribute("disabled"))).toBe(true);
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
    expect(screen.getByText("67%")).toBeTruthy();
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
    expect(serverDom(list).querySelector('input[type="checkbox"]')?.hasAttribute("disabled")).toBe(true);
    expect(prompts).toContain("第一行\n第二行");
    expect(serverDom(prompts).querySelector("button")?.hasAttribute("disabled")).toBe(true);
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
  expect(screen.getByText("每筆成交扣掉廣告費後，還剩約 1,400 元毛利。")).toBeTruthy();
});

it("複製結果顯示在對應指令旁", async () => {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  render(<ToolBody tool={tool("PROMPTS", { prompts: [{ id: "a", title: "第一則", when: "使用", text: "內容一" }, { id: "b", title: "第二則", when: "使用", text: "內容二" }] })} html={null} />);
  fireEvent.click(screen.getByRole("button", { name: "複製指令：第二則" }));
  await waitFor(() => expect(screen.getByText("已複製指令。").closest("section")?.textContent).toContain("第二則"));
});

it.each([
  [1000, "廣告費比每筆毛利多 600 元。先提高詢問率或成交率，再加預算。"],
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

it.each(["0", "-1", "abc"])("選填毛利填 %s 時其他結果照常，只在該欄提示並省略判讀", (gross) => {
  const { container } = render(<ToolBody tool={budgetTool({ ...budget, grossProfitPerDeal: 3000 })} html={null} />);
  fireEvent.change(screen.getByLabelText(/每筆成交毛利/), { target: { value: gross } });
  expect(screen.getByText("32,000 元")).toBeTruthy();
  expect(screen.getByLabelText(/每筆成交毛利/).getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByLabelText(/每月想成交幾筆/).getAttribute("aria-invalid")).toBeNull();
  expect(container.querySelector(".tool-verdict")).toBeNull();
});

it("每筆成交毛利標示選填", () => {
  render(<ToolBody tool={budgetTool()} html={null} />);
  expect(screen.getByLabelText("每筆成交毛利（元，選填）")).toBeTruthy();
});

it("試算器的 live 區只有一句摘要，停止輸入後才更新", () => {
  vi.useFakeTimers();
  try {
    const { container } = render(<ToolBody tool={budgetTool()} html={null} />);
    expect(container.querySelectorAll("[aria-live]")).toHaveLength(1);
    expect(liveRegion(container).textContent).toBe("");
    const deals = screen.getByLabelText(/每月想成交幾筆/);
    fireEvent.change(deals, { target: { value: "4" } });
    act(() => vi.advanceTimersByTime(300));
    fireEvent.change(deals, { target: { value: "40" } });
    act(() => vi.advanceTimersByTime(300));
    expect(liveRegion(container).textContent).toBe("");
    act(() => vi.advanceTimersByTime(1000));
    expect(liveRegion(container).textContent).toBe("預估每月廣告費 64,000 元");
    fireEvent.change(deals, { target: { value: "0" } });
    act(() => vi.advanceTimersByTime(1000));
    expect(liveRegion(container).textContent).toBe("無法計算，請修正標示的欄位。");
    expect(container.querySelector(".tool-result")?.textContent).toContain("請修正標示的欄位");
  } finally {
    vi.useRealTimers();
  }
});

it("只改每筆毛利時也播報，內容含判讀句", () => {
  vi.useFakeTimers();
  try {
    const { container } = render(<ToolBody tool={budgetTool({ ...budget, grossProfitPerDeal: 3000 })} html={null} />);
    const gross = screen.getByLabelText(/每筆成交毛利/);
    fireEvent.change(gross, { target: { value: "2000" } });
    act(() => vi.advanceTimersByTime(1000));
    expect(liveRegion(container).textContent).toBe("預估每月廣告費 32,000 元。每筆成交扣掉廣告費後，還剩約 400 元毛利。");
    fireEvent.change(gross, { target: { value: "1000" } });
    act(() => vi.advanceTimersByTime(1000));
    expect(liveRegion(container).textContent).toBe("預估每月廣告費 32,000 元。廣告費比每筆毛利多 600 元。先提高詢問率或成交率，再加預算。");
  } finally {
    vi.useRealTimers();
  }
});

it("清單的 live 區只報完成度與剩餘項數", () => {
  vi.useFakeTimers();
  try {
    const items = [{ id: "a", text: "甲", important: true }, { id: "b", text: "乙", important: false }];
    const { container } = render(<ToolBody tool={tool("CHECKLIST", { items })} html={null} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /甲/ }));
    act(() => vi.advanceTimersByTime(1000));
    expect(liveRegion(container).textContent).toBe("完成度 67%，尚餘 1 項");
    expect(container.querySelectorAll("[aria-live]")).toHaveLength(1);
    expect(liveRegion(container).querySelector("li")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["ad-budget", budget, /每月想成交幾筆/],
  ["ad-performance", { adSpend: 30000, revenue: 120000, grossMarginRate: 45 }, /^廣告費/],
] as const)("%s 輸入 0、空白或負數時提示修正，不出現 NaN 或 Infinity", (key, defaults, label) => {
  const { container } = render(<ToolBody tool={tool("CALCULATOR", { defaults }, key)} html={null} />);
  const input = screen.getByLabelText(label);
  for (const value of ["0", "", "-1"]) {
    fireEvent.change(input, { target: { value } });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("請修正標示的欄位。")).toBeTruthy();
    expect(container.querySelector(".tool-result-primary")).toBeNull();
    expect(container.textContent).not.toMatch(/NaN|Infinity|∞|非數值/);
  }
});

it("站長輸入的程式碼照原文顯示，不成為元素", () => {
  const code = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  for (const subject of [
    tool("CHECKLIST", { items: [{ id: "a", text: code, important: false }] }),
    tool("PROMPTS", { prompts: [{ id: "a", title: code, when: code, text: code }] }),
    tool("DOWNLOAD", { text: code, url: "https://example.com/template" }),
  ]) {
    const dom = serverDom(renderToStaticMarkup(<ToolBody tool={subject} html={null} />));
    expect(dom.body.textContent).toContain(code);
    expect(dom.querySelector("img, script")).toBeNull();
  }
});

it("重要項目用標籤標示", () => {
  const { container } = render(<ToolBody tool={tool("CHECKLIST", { items: [{ id: "a", text: "甲", important: true }] })} html={null} />);
  expect(container.querySelector("label .tool-tag")?.textContent).toBe("重要");
  expect(container.textContent).not.toContain("重要：");
});

it.each([
  [120000, "廣告費有賺回來。還要再扣人事、運費等其他成本。"],
  [50000, "營收至少要 66,667 元，才能打平廣告費。"],
])("成效試算營收 %i 時顯示判讀句", (revenue, expected) => {
  render(<ToolBody tool={tool("CALCULATOR", { defaults: { adSpend: 30000, revenue, grossMarginRate: 45 } }, "ad-performance")} html={null} />);
  expect(screen.getByText(expected)).toBeTruthy();
});
