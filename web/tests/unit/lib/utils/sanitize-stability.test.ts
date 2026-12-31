/**
 * 固定頁面發布時逐字比對草稿與重新清理的結果，因此已存內容再清理一次必須完全相同。
 * 樣本是保留分隔線與對齊之前的清理器（PR #275）的實際輸出，不可隨清理規則更新。
 */
import { expect, it } from "vitest";
import { sanitizeContentByMode } from "@/lib/content-pipeline";

const VISUAL = [
  '<p><a target="_blank" rel="noopener noreferrer" href="https://example.com/a?x=1&amp;y=2">一</a></p>',
  '<p><a href="/blog/a" title="題" target="_blank" rel="noopener noreferrer">二</a><a rel="noopener noreferrer" title="題" href="#b" target="_self">三</a></p>',
  '<p><a target="_blank" rel="noopener noreferrer">信箱</a></p>',
  "<h2>標題</h2><h3>小標</h3><p>上<br />下 &amp; <strong>粗</strong> <em>斜</em> <u>底</u> <s>刪</s> <code>碼</code></p>",
  '<img src="/api/files/a" alt="圖" title="題" width="200" height="100" /><img width="50" alt="" src="data:image/png;base64,AAAA" />',
  "<ul><li><p>甲</p></li></ul><ol><li>乙</li></ol><blockquote><p>引</p><cite>源</cite></blockquote><pre><code>a &lt; b</code></pre>",
];

const RAW = [
  '<p style="color: red;text-align: justify !important" class="lead" id="a">段</p><h2 id="t" style="margin:0 auto">標題</h2><h3 data-x="1" style="text-align:center">小標</h3>',
  '<a class="btn" target="_blank" rel="noopener noreferrer" style="color:red" href="https://example.com" id="b">一</a><a href="mailto:a@example.com" name="n" title="題" rel="noopener noreferrer">二</a><a id="c" name="top" rel="noopener noreferrer">錨點</a>',
  '<ol class="steps" style="list-style:none" id="o"><li>x</li></ol><hr class="line" style="border:0" /><img class="w" src="/a.png" style="width:50%" alt="圖" width="10" />',
  '<style>.a > .b{color:red}</style><div class="a"><table><tr><td colspan="2" align="center">格</td></tr></table></div>',
];

it.each([...VISUAL.map((html) => [false, html] as const), ...RAW.map((html) => [true, html] as const)])(
  "已存內容再清理一次逐字相同（原始 HTML：%s）：%s", (raw, html) => {
    expect(sanitizeContentByMode(html, raw)).toBe(html);
  });
