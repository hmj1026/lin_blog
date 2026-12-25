// @ts-expect-error 專案未安裝 @types/jsdom；解析結果在 parse 定型為 Document
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { prepareForRender } from "@/lib/content-pipeline";
import { buildRawPostSrcDoc } from "@/lib/frontend/raw-srcdoc";
import { sanitizeRawPostHtml } from "@/lib/utils/sanitize";

/** 消毒後不應存在的元素。 */
const FORBIDDEN = new Set([
  "script", "iframe", "object", "embed", "form", "input", "button", "base", "meta", "link",
  "svg", "math", "frame", "textarea", "xmp", "noscript", "template",
]);

// 開啟指令碼時的解析方式與預覽 iframe 相同（noscript 等的解讀不同）；outside-only 不會執行內容
const { window } = new JSDOM("", { runScripts: "outside-only" });
const parse = (html: string): Document => new window.DOMParser().parseFromString(html, "text/html");

/** 回傳元素本身的危險之處：禁止的元素、事件屬性、可執行的網址。 */
function dangers(elements: Iterable<Element>): string[] {
  const found: string[] = [];
  for (const element of elements) {
    const tag = element.localName;
    if (FORBIDDEN.has(tag)) found.push(`<${tag}>`);
    for (const { name, value } of element.attributes) {
      if (/^on/.test(name)) found.push(`${tag}[${name}]`);
      if (!/^(href|src|action|formaction)$/.test(name)) continue;
      const url = value.replace(/[\u0000-\u0020]/g, "").toLowerCase();
      if (/^(javascript|vbscript):/.test(url) || (url.startsWith("data:") && tag !== "img")) found.push(`${tag}[${name}=${value}]`);
    }
  }
  return found;
}

const inBody = (html: string) => dangers(parse(`<!DOCTYPE html><html><head></head><body>${html}</body></html>`).body.querySelectorAll("*"));

/** 公開頁實際送進 iframe 的文件；只允許系統自己的一段指令碼。 */
function inSrcDoc(html: string): string[] {
  const document = parse(buildRawPostSrcDoc(prepareForRender(html, true).html));
  const scripts = [...document.querySelectorAll("script")];
  const extraScripts = scripts.length === 1 && scripts[0].textContent?.includes("reportHeight") ? [] : [`scripts=${scripts.length}`];
  return [...extraScripts, ...dangers(document.body.querySelectorAll(":not(script)"))];
}

/** 連續清理三次：每次都安全，且第一次之後不再改變（草稿儲存與發布各清理一次）。 */
function check(input: string): string | null {
  const first = sanitizeRawPostHtml(input);
  let output = first;
  for (let pass = 1; pass <= 3; pass++) {
    const found = inBody(output);
    if (found.length) return `第 ${pass} 次：${found.join(",")}`;
    const next = sanitizeRawPostHtml(output);
    if (next !== first) return `第 ${pass + 1} 次結果與第一次不同：${first} => ${next}`;
    output = next;
  }
  const rendered = inSrcDoc(first);
  return rendered.length ? `srcDoc：${rendered.join(",")}` : null;
}

const P = "<img src=x onerror=MARK()>";
const SCRIPT = "<script>MARK()</script>";

describe("原始 HTML 消毒", () => {
  it.each(Object.entries({
    "@import 兩段接合": `<p>ok</p><style></sty@imp@import y;ort x;le>${SCRIPT}</style>`,
    "@import 單段接合": `<style></sty@import x;le>${SCRIPT}</style>`,
    "binding 接合": `<style></sty-moz-binding:x;le>${P}</style>`,
    "匯入接在結束標籤名後": `<style></style@import;>${P}</style>`,
    "binding 接在結束標籤名後": `<style></style-moz-binding:x;>${P}</style>`,
    "expression 接在結束標籤名後": `<style></styleexpression(>${P}</style>`,
    "清理兩次才成形（binding）": `<style></style-moz-binding@import;:x;>${P}</style>`,
    "清理兩次才成形（expression）": `<style></styleexpression@import;(>${P}</style>`,
    "屬性值裡的 style 文字": `<div title=" style='@import" data-;="y onmouseover=MARK() '">x</div>`,
    "屬性值裡的 style 文字（兩次）": `<div title=" style='-moz-binding@import;:x" data-;="y onmouseover=MARK() '">x</div>`,
    "大寫標籤": `<STYLE></STYLE@IMPORT;>${P}</STYLE>`,
    "實體": `<style></style&#64;import;>${P}</style>`,
    "註解": `<style><!--</style@import;>${P}--></style>`,
    "未關閉": `<style></style@import;>${P}`,
    "斜線結束": `<style></style/>${P}</style>`,
    "svg 內的 style": `<svg><style></style@import;>${P}</style></svg>`,
    "svg 巢狀 style": "<svg><style><style>@import url(x);</style>@import url(y);</style></svg>",
    "math 內的 style": `<math><style>${P}</style></math>`,
    "math 巢狀 style": `<math><style><style></style>${P}</style></math>`,
    "屬性含大於號": `<div title="a>b" style="color:red" data-x='c>d'>x</div>`,
    "屬性值含引號": `<p title='" onclick=MARK() x="' style='a:"b"'>x</p>`,
    "屬性清理跨越標籤（雙引號）": `<style> style="</style><p>@import</p><style>;${SCRIPT}</style><style>"</style>`,
    "屬性清理跨越標籤（單引號）": `<style> style='</style><p>@import</p><style>;${SCRIPT}</style><style>'</style>`,
    "多層巢狀接合": "<style></s</s@import a;ty@import b;le></sty@import c;le></style>",
    "xmp": `<xmp></xmp>${P}<xmp>${SCRIPT}</xmp>`,
    "標題與備援內容": `<title></title><noembed>${P}</noembed><noframes>${P}</noframes><iframe>${P}</iframe><plaintext>${P}`,
    "危險連結": `<a href="javascript:MARK()">a</a><a href=" JaVaScRiPt:MARK()">b</a><a href="data:text/html,x">c</a>`,
    "匯入的圖片網址含樣式結束": `<style><img src="/style>${P}</style>`,
  }))("%s", (_name, input) => {
    expect(check(input)).toBeNull();
  });

  /** 固定種子的 3000 組輸入；分段檢查，主機忙碌時單段也不會逾時。 */
  const RANDOM_CHUNK = 750;
  const randomInputs = (() => {
    const tokens = [
      "<style>", "</style>", "</style", "</STYLE", "<div ", "<p>", "<h2>", "<svg>", "</svg>", "<math>", "<!--", "-->", "<![CDATA[",
      "@import", "-moz-binding", "behavior", "expression", "url(", "javascript:", ":", ";", "(", ")", "{", "}", "x", " ", "\t", "\n", "\f", "/", ">",
      "\"", "'", "=", " style=", " title=", " data-;=", P, SCRIPT, "<a href=\"javascript:MARK()\">", "<img src=\"", "&lt;", "&#64;", "<iframe>",
      "<textarea>", "<xmp>", "<noscript>",
    ];
    let seed = 12345;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * limit);
    };
    const many = (count: number) => Array.from({ length: count }, () => tokens[random(tokens.length)]).join("");
    const shapes = [
      () => many(2 + random(10)),
      () => `<style></style${many(1 + random(5))}${P}</style>`,
      () => `<div title=" style='${many(1 + random(4))}" data-;="y onmouseover=MARK() '">x</div>`,
      () => `<style>${many(random(6))}</style><p style="${many(random(4))}">${many(random(4))}</p>`,
    ];
    return Array.from({ length: RANDOM_CHUNK * 4 }, () => shapes[random(shapes.length)]());
  })();

  it.each([0, 1, 2, 3])("固定種子的隨機輸入都安全且清理一次即穩定（第 %i 段）", (chunk) => {
    const failures: Array<{ input: string; reason: string }> = [];
    for (const input of randomInputs.slice(chunk * RANDOM_CHUNK, (chunk + 1) * RANDOM_CHUNK)) {
      if (failures.length >= 3) break;
      const reason = check(input);
      if (reason) failures.push({ input, reason });
    }
    expect(failures).toEqual([]);
  }, 30_000);

  it.each(Object.entries({
    "url() 空白": `<style>url(javascript:${" ".repeat(80_000)}</style>`,
    "url() 引號前後空白": `<style>url(${" ".repeat(50_000)}'${" ".repeat(50_000)}x</style>`,
    "屬性中的空白": `<p style="url(javascript:${" ".repeat(80_000)}">x</p>`,
    "重複的 url(": `<style>${"url(javascript:".repeat(20_000)}</style>`,
    "expression 空白": `<style>${`expression${" ".repeat(100)}`.repeat(1_000)}</style>`,
  }))("%s的清理時間有上限", (_name, input) => {
    const started = performance.now();
    sanitizeRawPostHtml(input);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it.each([
    '<style>.a > .b { color: red; scroll-behavior: smooth; overscroll-behavior: contain }</style>',
    '<style>@media (width < 600px) { .a::after { content: "<b>"; } }</style>',
    '<style>.a { background: url("data:image/png;base64,AAAA"); }</style>',
    '<style>@keyframes k{from{opacity:0}to{opacity:1}} a[href^="x"]{font-family:"A B"} /* c > d */</style>',
    '<style>.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}</style>',
    '<div style="color:red;transition-behavior:allow-discrete" title="1&gt;0">t</div>',
    '<div style="color:red; /* note */ background:blue">t</div>',
  ])("正常的樣式原樣保留：%s", (html) => {
    expect(sanitizeRawPostHtml(html)).toBe(html);
  });

  it("移除樣式中的危險構造並保留連結的 rel", () => {
    const out = sanitizeRawPostHtml('<style>@import url(x.css); a{-moz-binding:url(x);behavior:url(y)}</style><a href="https://x.test" style="behavior:url(z);color:red">l</a>');
    expect(out).not.toMatch(/@import|-moz-binding|behavior/);
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).toContain("color:red");
  });

  it("樣式區塊中的結束標籤寫法改為跳脫形式", () => {
    expect(sanitizeRawPostHtml('<style>.a{content:"</p>"}</style>')).toBe('<style>.a{content:"<\\/p>"}</style>');
  });
});
