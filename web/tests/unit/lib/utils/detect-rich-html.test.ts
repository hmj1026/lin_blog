import { describe, expect, it } from "vitest";

import { containsScriptTag, detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";

describe("腳本標籤偵測", () => {
  it.each(["<ScRiPt>", '<script src="app.js">', "<script/>", "<script"])("辨認腳本標籤 %s", (html) => {
    expect(containsScriptTag(html)).toBe(true);
  });

  it.each(["<scripted>", "<script-x>", "&lt;script&gt;"])("忽略其他標籤或顯示用文字 %s", (html) => {
    expect(containsScriptTag(html)).toBe(false);
  });
});

describe("detectStrippedRichHtml", () => {
  it("returns true for content containing a <div> block", () => {
    expect(detectStrippedRichHtml("<div>content</div>")).toBe(true);
  });

  it("returns true for content containing a <section> block", () => {
    expect(detectStrippedRichHtml("<section>content</section>")).toBe(true);
  });

  it("returns true for content containing a <table> block", () => {
    expect(detectStrippedRichHtml("<table><tr><td>1</td></tr></table>")).toBe(true);
  });

  it("returns true when content has an inline style attribute", () => {
    expect(detectStrippedRichHtml('<p style="color:red">x</p>')).toBe(true);
  });

  it("returns true when content contains a <style> block", () => {
    expect(detectStrippedRichHtml("<p>x</p><style>.a{color:red}</style>")).toBe(true);
  });

  it("returns true for <h1> (not in the strict allowlist, so stripped)", () => {
    expect(detectStrippedRichHtml('<h1 id="hero">T</h1>')).toBe(true);
  });

  it("returns true for <h4>/<h5>/<h6> (stripped by the strict sanitizer)", () => {
    expect(detectStrippedRichHtml("<h4>T</h4>")).toBe(true);
    expect(detectStrippedRichHtml("<h5>T</h5>")).toBe(true);
    expect(detectStrippedRichHtml("<h6>T</h6>")).toBe(true);
  });

  it("returns true when content carries an id attribute (stripped by strict sanitizer)", () => {
    expect(detectStrippedRichHtml('<p id="anchor">x</p>')).toBe(true);
  });

  it("returns true when content carries a class attribute (stripped by strict sanitizer)", () => {
    expect(detectStrippedRichHtml('<p class="lead">x</p>')).toBe(true);
  });

  it("returns false for pure WYSIWYG content using only strict-allowlist tags", () => {
    expect(
      detectStrippedRichHtml("<h2>T</h2><p><strong>b</strong> <em>i</em></p><ul><li>a</li></ul>")
    ).toBe(false);
  });

  it.each([
    ["以純文字貼入的標籤", "<p>&lt;div style=\"color:red\"&gt;測試&lt;/div&gt;</p>"],
    ["以純文字貼入的 id 與 class", "<p>&lt;p id=\"a\" class='b'&gt;</p>"],
    ["內文提到屬性寫法", "<p>寫成 style=\"color:red\" 或 class=\"lead\"</p>"],
    ["屬性值提到標籤與屬性", "<p><img src=\"/a.png\" alt=\"<div> 的 style='x' > 範例\"></p>"],
  ])("不會被移除的文字不警告：%s", (_name, html) => {
    expect(detectStrippedRichHtml(html)).toBe(false);
  });

  it.each([
    ["跳脫文字之後的真正標籤", "<p>&lt;div&gt;</p><div>版型</div>"],
    ["屬性值含大於符號", "<p title=\"a > b\" style=\"color:red\">x</p>"],
    ["屬性換行且大寫", "<P\n  STYLE = 'color:red'>x</P>"],
    ["屬性值沒有引號", "<p class=lead>x</p>"],
    ["前一個屬性後沒有空白", "<img alt=\"圖\"style=\"width:1px\">"],
    ["自我結尾的標籤", "<div/>"],
  ])("會被移除的格式照樣警告：%s", (_name, html) => {
    expect(detectStrippedRichHtml(html)).toBe(true);
  });

  it("returns false for empty string", () => {
    expect(detectStrippedRichHtml("")).toBe(false);
  });

  it("returns false for plain text", () => {
    expect(detectStrippedRichHtml("just some plain text")).toBe(false);
  });
});
