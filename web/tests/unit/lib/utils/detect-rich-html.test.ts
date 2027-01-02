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
  it.each([
    ["<div> 區塊", "<div>content</div>"],
    ["<section> 區塊", "<section>content</section>"],
    ["<table> 區塊", "<table><tr><td>1</td></tr></table>"],
    ["inline style 屬性", '<p style="color:red">x</p>'],
    ["<style> 區塊", "<p>x</p><style>.a{color:red}</style>"],
    ["<h1> 標籤", '<h1 id="hero">T</h1>'],
    ["<h4> 標籤", "<h4>T</h4>"],
    ["<h5> 標籤", "<h5>T</h5>"],
    ["<h6> 標籤", "<h6>T</h6>"],
    ["id 屬性", '<p id="anchor">x</p>'],
    ["class 屬性", '<p class="lead">x</p>'],
  ])("偵測到會被移除的內容：%s", (_name, html) => {
    expect(detectStrippedRichHtml(html)).toBe(true);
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
