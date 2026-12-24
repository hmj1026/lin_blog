import { DomUtils, parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { sanitizeRawPostHtml } from "@/lib/utils/sanitize";

/** 以 HTML 解析器判斷是否出現可執行的元素。 */
const hasScript = (html: string) => DomUtils.getElementsByTagName("script", parseDocument(html).children, true).length > 0;

const SCRIPT = "<script>MARK()</script>";

describe("CSS 清理不可改變標籤邊界", () => {
  it.each([
    ["@import 兩段接合", `<p>ok</p><style></sty@imp@import y;ort x;le>${SCRIPT}</style>`],
    ["@import 單段接合", `<style></sty@import x;le>${SCRIPT}</style>`],
    ["binding 規則接合", `<style></sty-moz-binding:x;le>${SCRIPT}</style>`],
    ["binding 之後再匯入", `<style></sty@imp-moz-binding:x;ort y;le>${SCRIPT}</style>`],
    ["behavior 規則接合", `<style></sty;behavior:x;le>${SCRIPT}</style>`],
    ["behavior 之後再匯入", `<style></sty@imp;behavior:x;ort y;le>${SCRIPT}</style>`],
    ["屬性清理跨越標籤（雙引號）", `<style> style="</style><p>@import</p><style>;${SCRIPT}</style><style>"</style>`],
    ["屬性清理跨越標籤（單引號）", `<style> style='</style><p>@import</p><style>;${SCRIPT}</style><style>'</style>`],
  ])("%s：重複清理後指令碼仍不是元素", (_name, input) => {
    let output = input;
    for (let pass = 0; pass < 3; pass++) {
      output = sanitizeRawPostHtml(output);
      expect(hasScript(output)).toBe(false);
    }
  });

  it("正常的 CSS 與屬性內容不變", () => {
    const html = '<style>.a > .b { color: red; scroll-behavior: smooth }</style><div title="1>0" style="color:red">文字</div>';
    expect(sanitizeRawPostHtml(html)).toBe('<style>.a > .b { color: red; scroll-behavior: smooth }</style><div title="1&gt;0" style="color:red">文字</div>');
  });

  it("仍移除樣式區塊與屬性中的危險構造", () => {
    const out = sanitizeRawPostHtml('<style>@import url(x.css); a{-moz-binding:url(x);behavior:url(y)}</style><p style="behavior:url(z)">好</p>');
    expect(out).not.toMatch(/@import|-moz-binding|behavior/);
    expect(out).toContain("好");
  });
});
