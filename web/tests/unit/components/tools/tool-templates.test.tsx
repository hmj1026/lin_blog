import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToolList } from "@/components/templates/tool-list";
import { ToolDetail } from "@/components/templates/tool-detail";
import { toPublicTool } from "@/modules/tools/client";

vi.mock("@/components/tools/interactive-loaders", () => ({ Calculator: () => null, Checklist: () => null, PromptLibrary: () => null }));

const tool = toPublicTool({ slug: "check", kind: "CHECKLIST", calculatorKey: null, content: {
  name: "檢查工具", summary: "檢查內容", whenToUse: "開始之前", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "", items: [{ id: "one", text: "第一項", important: true }],
} })!;

describe("共用工具範本", () => {
  it("卡片呈現預覽與操作，單一工具也可顯示", () => {
    const html = renderToStaticMarkup(<ToolList tools={[tool]} />);
    expect(html).toContain("第一項");
    expect(html).toContain("開始檢查");
    expect(html).toContain('href="/tools/check"');
    expect(html).not.toContain("<main");
  });
  it("工具頁呈現各區塊與返回連結", () => {
    const html = renderToStaticMarkup(<ToolDetail tool={tool} html={null} next={null} />);
    expect(html).toContain("什麼時候用");
    expect(html).toContain("← 全部工具");
    expect(html).not.toContain("<main");
  });
  it("「什麼時候用」空白時不輸出該段", () => {
    const blank = { ...tool, content: { ...tool.content, whenToUse: "  " } } as typeof tool;
    expect(renderToStaticMarkup(<ToolDetail tool={blank} html={null} next={null} />)).not.toContain("什麼時候用");
  });
});
