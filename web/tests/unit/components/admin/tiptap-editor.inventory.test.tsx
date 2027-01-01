/**
 * 盤點編輯器能產生的格式與屬性，以及儲存後的結果。
 * 種類由編輯器的 schema 列舉：套件更新或新增 extension 而多出格式時會失敗，須在此決定如何處理。
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, waitFor } from "@testing-library/react";
import { openEditor, outcomeOf } from "./tiptap-content";

// jsdom 沒有版面；貼上後捲動到游標時需要這個方法
beforeAll(() => { Range.prototype.getClientRects = () => [] as unknown as DOMRectList; });
afterEach(cleanup);

type Outcome = ReturnType<typeof outcomeOf>;

/** 格式或「格式.屬性」 → 載入編輯器的內容、輸出須含的片段、儲存後的結果。 */
const FORMATS: Record<string, [html: string, output: string, outcome: Outcome]> = {
  paragraph: ["<p>x</p>", "<p>x</p>", "保留"],
  "paragraph.textAlign": ['<p style="text-align:center">x</p>', "center", "保留"],
  heading: ["<h2>x</h2><h3>y</h3>", "<h3>", "保留"],
  "heading.level": ["<h3>x</h3>", "<h3>", "保留"],
  "heading.textAlign": ['<h2 style="text-align:right">x</h2>', "right", "保留"],
  blockquote: ["<blockquote><p>x</p></blockquote>", "<blockquote>", "保留"],
  bulletList: ["<ul><li><p>x</p></li></ul>", "<ul>", "保留"],
  listItem: ["<ul><li><p>x</p></li></ul>", "<li>", "保留"],
  orderedList: ["<ol><li><p>x</p></li></ol>", "<ol>", "保留"],
  "orderedList.start": ['<ol start="3"><li><p>x</p></li></ol>', 'start="3"', "保留"],
  "orderedList.type": ['<ol type="a"><li><p>x</p></li></ol>', 'type="a"', "警告"],
  codeBlock: ["<pre><code>x</code></pre>", "<pre><code>", "保留"],
  "codeBlock.language": ['<pre><code class="language-js">x</code></pre>', "language-js", "警告"],
  horizontalRule: ["<hr>", "<hr>", "保留"],
  hardBreak: ["<p>x<br>y</p>", "<br>", "保留"],
  imageResize: ['<img src="/a.png">', "<img", "保留"],
  "imageResize.src": ['<img src="/a.png">', 'src="/a.png"', "保留"],
  "imageResize.alt": ['<img src="/a.png" alt="圖">', 'alt="圖"', "保留"],
  "imageResize.title": ['<img src="/a.png" title="題">', 'title="題"', "保留"],
  "imageResize.width": ['<img src="/a.png" width="200">', 'width="200"', "保留"],
  "imageResize.height": ['<img src="/a.png" height="100">', 'height="100"', "保留"],
  "imageResize.data-mobile-src": ['<img src="/a.png" data-mobile-src="/api/files/m">', 'data-mobile-src="/api/files/m"', "保留"],
  "imageResize.data-mobile-width": ['<img src="/a.png" data-mobile-src="/api/files/m" data-mobile-width="750">', 'data-mobile-width="750"', "保留"],
  "imageResize.data-mobile-height": ['<img src="/a.png" data-mobile-src="/api/files/m" data-mobile-height="1000">', 'data-mobile-height="1000"', "保留"],
  // 編輯器內部的版面；對齊控制已隱藏，寬度另存於 width
  "imageResize.containerStyle": ['<img src="/a.png" width="200">', "containerstyle=", "保留"],
  "imageResize.wrapperStyle": ['<img src="/a.png">', "wrapperstyle=", "保留"],
  bold: ["<p><strong>x</strong></p>", "<strong>", "保留"],
  italic: ["<p><em>x</em></p>", "<em>", "保留"],
  underline: ["<p><u>x</u></p>", "<u>", "保留"],
  strike: ["<p><s>x</s></p>", "<s>", "保留"],
  code: ["<p><code>x</code></p>", "<code>", "保留"],
  link: ['<p><a href="https://example.com">x</a></p>', "<a ", "保留"],
  "link.href": ['<p><a href="/blog/a">x</a></p>', 'href="/blog/a"', "保留"],
  "link.target": ['<p><a href="/a" target="_self">x</a></p>', 'target="_self"', "保留"],
  // 清理器一律改為 noopener noreferrer，屬安全設定而非編輯者選擇的格式
  "link.rel": ['<p><a href="/a" rel="nofollow">x</a></p>', 'rel="nofollow"', "保留"],
  "link.title": ['<p><a href="/a" title="題">x</a></p>', 'title="題"', "保留"],
  "link.class": ['<p><a href="/a" class="b">x</a></p>', 'class="b"', "警告"],
};

describe("編輯器的格式與屬性", () => {
  it("每一種都已列出", async () => {
    const { schema } = (await openEditor()).editor;
    const names = [...Object.values(schema.nodes), ...Object.values(schema.marks)]
      .filter(({ name }) => !["doc", "text"].includes(name))
      .flatMap(({ name, spec }) => [name, ...Object.keys(spec.attrs ?? {}).map((attribute) => `${name}.${attribute}`)]);
    expect(names.sort()).toEqual(Object.keys(FORMATS).sort());
  });

  it.each(Object.entries(FORMATS))("%s", async (_name, [html, output, outcome]) => {
    const { editor } = await openEditor(html);
    expect(editor.getHTML()).toContain(output);
    expect(outcomeOf(editor.getHTML())).toBe(outcome);
  });
});

describe("連結與圖片的網址", () => {
  it.each<[string, Outcome]>([
    ["mailto:a@example.com?subject=%E4%BD%A0%E5%A5%BD", "保留"], ["tel:+886212345678", "保留"], ["//example.com/a", "保留"],
    ["#section", "保留"], ["ftp://example.com/a", "警告"], ["sms:123", "警告"],
  ])("連結 %s", async (href, outcome) => {
    const { editor } = await openEditor(`<p><a href="${href}">x</a></p>`);
    expect(editor.getHTML()).toContain(`href="${href}"`);
    expect(outcomeOf(editor.getHTML())).toBe(outcome);
  });

  it.each<[string, Outcome]>([
    ["data:image/png;base64,AAAA", "保留"], ["https://example.com/a.png", "保留"], ["file:///C:/a.png", "警告"], ["blob:https://example.com/1", "警告"],
  ])("圖片 %s", async (src, outcome) => {
    const { editor } = await openEditor(`<img src="${src}">`);
    expect(outcomeOf(editor.getHTML())).toBe(outcome);
  });
});

describe("輸入時自動轉換", () => {
  it.each<[string, string, Outcome]>([
    ["## ", "<h2>", "保留"], ["### ", "<h3>", "保留"], ["- ", "<ul>", "保留"], ["3. ", '<ol start="3">', "保留"], ["0. ", '<ol start="0">', "保留"],
    ["> ", "<blockquote>", "保留"], ["---", "<hr>", "保留"], ["``` ", "<pre><code>", "保留"], ["```js ", "language-js", "警告"],
    ["~~~js ", "language-js", "警告"], ["**粗**", "<strong>", "保留"], ["*斜*", "<em>", "保留"], ["~~刪~~", "<s>", "保留"], ["`碼`", "<code>", "保留"],
    ["![圖](/a.png)", 'src="/a.png"', "保留"],
    ["寫信到 me@example.com ", 'href="mailto:me@example.com"', "保留"], ["見 https://example.com/a ", 'href="https://example.com/a"', "保留"],
  ])("%s", async (text, output, outcome) => {
    const { editor, read } = await openEditor("<p></p>");
    editor.chain().insertContent(text, { applyInputRules: true }).run();
    await waitFor(() => expect(read()).toContain(output));
    expect(outcomeOf(read())).toBe(outcome);
  });
});

describe("貼上網頁內容", () => {
  it.each<[string, string, Outcome]>([
    ["其他格式當下移除", '<div style="color:red"><h1 id="a">標題</h1><table><tr><td>格</td></tr></table><p style="text-align:justify;color:red"><span class="b">字</span></p></div>', "保留"],
    ["Email 與電話連結", '<p><a href="mailto:a@example.com">信</a><a href="tel:0212345678">電話</a></p>', "保留"],
    ["從 5 開始的清單", '<ol start="5"><li>x</li></ol>', "保留"],
    ["英文字母編號的清單", '<ol style="list-style-type:lower-alpha"><li>x</li></ol>', "警告"],
    ["帶有 class 的連結", '<p><a class="b" href="/a">x</a></p>', "警告"],
    ["不安全的連結", '<p><a href="javascript:alert(1)">x</a></p>', "保留"],
  ])("%s", async (_name, html, outcome) => {
    const { editor, read } = await openEditor("<p></p>");
    editor.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
    expect(read()).not.toMatch(/<(?:div|span|table|h1)|color|justify|javascript/);
    expect(outcomeOf(read())).toBe(outcome);
  });
});
