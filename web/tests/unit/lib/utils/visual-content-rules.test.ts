/** 一般模式允許的分隔線與對齊：清理器只留下安全的值，偵測與清理的結果一致。 */
import { describe, expect, it } from "vitest";
import { prepareForRender, sanitizeContentByMode } from "@/lib/content-pipeline";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import { VISUAL_ALIGNABLE_TAGS, VISUAL_ALIGNMENTS } from "@/lib/utils/visual-content-rules";

const clean = (html: string) => sanitizeContentByMode(html, false);

describe("一般模式保留分隔線與對齊", () => {
  it.each(VISUAL_ALIGNABLE_TAGS.flatMap((tag) => VISUAL_ALIGNMENTS.map((value) => [tag, value])))(
    "%s 靠 %s 保留且不警告", (tag, value) => {
      const html = `<${tag} style="text-align: ${value};">內容</${tag}>`;
      const saved = `<${tag} style="text-align:${value}">內容</${tag}>`;
      expect(clean(html)).toBe(saved);
      expect(clean(saved)).toBe(saved);
      expect([html, saved].map(detectStrippedRichHtml)).toEqual([false, false]);
    });

  it("分隔線保留且不警告", () => {
    expect(clean("<p>上</p><hr><p>下</p>")).toBe("<p>上</p><hr /><p>下</p>");
    expect(detectStrippedRichHtml("<p>上</p><hr><p>下</p>")).toBe(false);
  });

  it("渲染時保留，標題仍有目錄錨點", () => {
    const { html, tocItems } = prepareForRender('<h2 style="text-align:center">章節</h2><hr /><p style="text-align:right">內文</p>', false);
    expect(html).toBe('<h2 style="text-align:center" id="toc-0">章節</h2><hr /><p style="text-align:right">內文</p>');
    expect(tocItems).toEqual([{ id: "toc-0", text: "章節", level: 2 }]);
  });
});

describe("一般模式移除其他樣式", () => {
  const CENTER = '<p style="text-align:center">x</p>';
  it.each([
    ["url()", '<p style="background:url(https://evil.test/a.png)">x</p>', "<p>x</p>"],
    ["對齊的值夾帶 url()", '<p style="text-align:url(javascript:alert(1))">x</p>', "<p>x</p>"],
    ["expression", '<p style="text-align:expression(alert(1))">x</p>', "<p>x</p>"],
    ["值後面接其他內容", '<p style="text-align:center url(x)">x</p>', "<p>x</p>"],
    ["值後面換行接其他內容", '<p style="text-align:center\nurl(x)">x</p>', "<p>x</p>"],
    ["換行分隔的其他宣告", '<p style="text-align:center;\n\tposition:fixed">x</p>', CENTER],
    ["註解夾在屬性名稱", '<p style="text-/**/align:center">x</p>', "<p>x</p>"],
    ["註解後的其他宣告", '<p style="/*;*/position:fixed;text-align:center">x</p>', CENTER],
    ["大寫屬性名稱", '<p style="POSITION:fixed;TEXT-ALIGN:center">x</p>', "<p>x</p>"],
    ["大寫值", '<p style="text-align:CENTER">x</p>', "<p>x</p>"],
    ["多重宣告", '<p style="color:red;text-align:center;position:fixed">x</p>', CENTER],
    ["!important", '<p style="text-align:center !important">x</p>', "<p>x</p>"],
    ["!important 夾註解", '<p style="text-align:center !/**/ important">x</p>', "<p>x</p>"],
    ["屬性名稱跳脫", '<p style="text-\\61lign:center;p\\6fsition:fixed">x</p>', "<p>x</p>"],
    ["值跳脫", '<p style="text-align:\\63 enter">x</p>', "<p>x</p>"],
    ["提早結束規則", '<p style="text-align:center}*{position:fixed">x</p>', null],
    ["巢狀規則", '<p style="text-align:center;&:hover{position:fixed}">x</p>', CENTER],
    ["實體編碼的宣告", '<p style="text-align:center&#59;position:fixed">x</p>', CENTER],
    ["不提供的對齊值", '<p style="text-align:justify">x</p>', "<p>x</p>"],
    ["自訂屬性", '<p style="--x:url(x);text-align:var(--x)">x</p>', "<p>x</p>"],
    ["沒有引號的屬性值", "<p style=position:fixed>x</p>", "<p>x</p>"],
    ["其他標籤的對齊", '<blockquote style="text-align:center">x</blockquote>', "<blockquote>x</blockquote>"],
    ["連結夾帶樣式", '<a href="/a" style="position:fixed">x</a>', '<a href="/a" rel="noopener noreferrer">x</a>'],
    ["圖片夾帶樣式", '<img src="/a.png" style="text-align:center">', '<img src="/a.png" />'],
    ["清單項目夾帶樣式", '<ul style="color:red"><li style="text-align:center">x</li></ul>', "<ul><li>x</li></ul>"],
    ["分隔線夾帶屬性", '<hr class="a" id="b" style="text-align:center" onclick="alert(1)" width="1">', "<hr />"],
    ["對齊旁的其他屬性", '<p class="a" id="b" onclick="alert(1)" style="text-align:center">x</p>', CENTER],
  ])("%s", (_name, html, expected) => {
    const saved = clean(html);
    if (expected !== null) expect(saved).toBe(expected);
    expect(saved).not.toMatch(/url|expression|position|important|color|var\(|hover|onclick|[{}\\]/i);
    // 會移除的內容先警告；清理後的內容再開啟時不再警告
    expect(detectStrippedRichHtml(html)).toBe(true);
    expect(detectStrippedRichHtml(saved)).toBe(false);
    expect(clean(saved)).toBe(saved);
  });

  it("原始 HTML 模式照舊保留樣式", () => {
    const html = '<div style="color:red"><p style="text-align:justify">x</p><hr class="a" /></div>';
    expect(sanitizeContentByMode(html, true)).toBe(html);
  });
});
