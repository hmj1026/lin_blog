import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { V9ToolList } from "@/components/layouts/v9/templates/tool-list";
import { V9ToolDetail } from "@/components/layouts/v9/templates/tool-detail";
import { toPublicTool } from "@/modules/tools/client";

vi.mock("@/components/tools/interactive-loaders", () => ({ Calculator: () => null, Checklist: () => null, PromptLibrary: () => null }));

const tool = toPublicTool({
  slug: "budget", kind: "CALCULATOR", calculatorKey: "ad-budget",
  content: { name: "預算工具", summary: "估算費用", whenToUse: "規劃時", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "", defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } },
})!;

describe("V9 工具範本", () => {
  it("列表顯示預覽與操作，且不包含巢狀主地標", () => {
    const html = renderToStaticMarkup(<V9ToolList tools={[tool]} />);
    expect(html).toContain("32,000");
    expect(html).toContain("開始試算");
    expect(html).not.toContain("<main");
  });
  it("工具頁顯示各區塊與返回連結", () => {
    const html = renderToStaticMarkup(<V9ToolDetail tool={tool} html={null} next={{ href: "/services", label: "服務項目" }} />);
    expect(html).toContain("什麼時候用");
    expect(html).toContain("下一步：");
    expect(html).toContain("← 全部工具");
    expect(html).not.toContain("<main");
  });
});
