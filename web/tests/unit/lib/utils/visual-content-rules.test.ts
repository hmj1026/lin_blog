/** 一般模式允許的分隔線與對齊：清理器只留下安全的值，偵測與清理的結果一致。 */
import { DomUtils, parseDocument } from "htmlparser2";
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

  describe.each([["一般模式", false], ["原始 HTML 模式", true]])("連結網址：%s", (_mode, raw) => {
    /** 清理後連結的屬性；不看其他內容。 */
    const linkOf = (html: string) => {
      const [link] = DomUtils.getElementsByTagName("a", parseDocument(sanitizeContentByMode(html, raw)));
      return link.attribs;
    };

    it.each(["mailto:a@example.com?subject=Hi", "tel:+886-2-1234", "MailTo:a@example.com", "https://example.com", "/blog/a", "#a"])(
      "保留 %s", (href) => {
        expect(linkOf(`<a href="${href}">x</a>`)).toEqual({ href, rel: "noopener noreferrer" });
      });

    it.each([
      "javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "\u0001javascript:alert(1)", "java&#115;cript:alert(1)", "javascript&colon;alert(1)",
      "vbscript:msgbox(1)", "VBScript:msgbox(1)", "vb\tscript:msgbox(1)", "ftp://example.com", "sms:1", "file:///etc/passwd",
      "mailto:a@example.com\nbcc:b@example.com", "mailto:a@example.com\u0000", "mail\nto:a@example.com", "mailto:a@example.com&#13;&#10;x", "MAILTO:a\u0007@example.com", "\u0001tel:123", "tel:1\n2",
    ])("移除 %j", (href) => {
      expect(linkOf(`<a href="${href}">x</a>`)).toEqual({ rel: "noopener noreferrer" });
    });

    it("電話夾帶引號時不會多出屬性", () => {
      expect(linkOf('<a href="tel:1" onclick="alert(1)">x</a>')).toEqual({ href: "tel:1", rel: "noopener noreferrer" });
      expect(linkOf("<a href='tel:1\" onclick=\"alert(1)'>x</a>")).toEqual({ href: 'tel:1" onclick="alert(1)', rel: "noopener noreferrer" });
    });

    it.each(["mailto:a@example.com", "tel:1"])("圖片網址不接受 %s", (src) => {
      expect(sanitizeContentByMode(`<img src="${src}" alt="x">`, raw)).toBe('<img alt="x" />');
    });
  });

  it.each([
    ['<a href="ftp://example.com">x</a>', true], ['<a href="JavaScript:alert(1)">x</a>', true], ['<a href="mailto:a\n@example.com">x</a>', true],
    ['<a href="tel:1">x</a>', false], ['<a href="/a:b">x</a>', false], ['<a href="/a" download>x</a>', true], ['<p onclick="x()">x</p>', true],
    ['<img src="tel:1">', true], ['<img src="data:image/png;base64,AA" containerstyle="width: 1px" wrapperstyle="margin: 0">', false],
  ])("儲存前的警告：%j 為 %s", (html, warned) => {
    expect(detectStrippedRichHtml(html)).toBe(warned);
  });

  it.each([
    ["3", "3"], ["0", "0"], ["-2", "-2"], ["1.5", null], ["3x", null], ["abc", null], ["NaN", null], ["", null], ["1e3", null], [" 3", null], ["３", null],
    ["3\n4", null], ["3&quot; onclick=&quot;alert(1)", null],
  ])("有序清單的起始編號 %j 清理後為 %j", (start, kept) => {
    const html = `<ol start="${start}"><li>x</li></ol>`;
    const saved = kept === null ? "<ol><li>x</li></ol>" : html;
    expect(clean(html)).toBe(saved);
    expect(sanitizeContentByMode(html, true)).toBe(saved);
    expect(detectStrippedRichHtml(html)).toBe(kept === null);
    expect(detectStrippedRichHtml(saved)).toBe(false);
  });

  it.each(["1", "a"])("有序清單的編號樣式 %s 先警告再移除", (type) => {
    const html = `<ol type="${type}" reversed><li>x</li></ol>`;
    expect(clean(html)).toBe("<ol><li>x</li></ol>");
    expect(detectStrippedRichHtml(html)).toBe(true);
  });

  it("原始 HTML 模式的有序清單同時保留起始編號與其他屬性", () => {
    const html = '<ol class="steps" start="3" style="color:red"><li>x</li></ol>';
    expect(sanitizeContentByMode(html, true)).toBe(html);
  });

  it("原始 HTML 模式照舊保留樣式", () => {
    const html = '<div style="color:red"><p style="text-align:justify">x</p><hr class="a" /></div>';
    expect(sanitizeContentByMode(html, true)).toBe(html);
  });
});
