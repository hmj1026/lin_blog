import { DomUtils, parseDocument } from "htmlparser2";
import { expect, it } from "vitest";
import { prepareForRender } from "@/lib/content-pipeline";
import { splitContent } from "@/lib/utils/split-content";

const img = '<img src="/a" alt="圖" srcset="/a 1x, /b 2x">';
const linked = '<p> <a href="/x">' + img + '</a> </p>';
const nested = "<blockquote><h2>引文</h2></blockquote><div><h2>內</h2></div><table><tr><td><h2>表</h2></td></tr></table>";
const media = '<iframe src="/x"></iframe><video controls src="/v"></video>';
const heading = '<h2 id="one">A <em>&amp; B</em></h2>';
const serialize = (html: string) => DomUtils.getOuterHTML(parseDocument(html), { encodeEntities: "utf8" });
const extract = (html: string) => splitContent(html, { extractFigure: true });

it("只在頂層二級標題切段，保留錨點、行內標記和空段", () => {
  expect(splitContent(nested + heading + "<h2>末</h2>" + media)).toEqual({
    lead: serialize(nested), figure: null,
    sections: [
      { id: "one", headingHtml: serialize(heading), bodyHtml: "" },
      { id: "", headingHtml: serialize("<h2>末</h2>"), bodyHtml: serialize(media) },
    ],
  });
});

it("任意兩段樣本相接後切段再組合，序列化結果不變", () => {
  const samples = ["", nested, media, heading, linked, img, "文字 &amp; &lt;\n", "<!--註--><p>文</p>"];
  for (const a of samples) for (const b of samples) {
    const { lead, sections, figure } = splitContent(a + b);
    expect(figure).toBeNull();
    expect(lead + sections.map(s => s.headingHtml + s.bodyHtml).join("")).toBe(serialize(a + b));
  }
});

it("跳過同網址的隱藏圖、追蹤像素，取出完整圖說並移除空容器", () => {
  const before = '<div hidden>' + img + '</div><img src="/a" width="1">';
  const figure = "<figure>" + linked + "<figcaption>甲 &amp; <em>乙</em></figcaption></figure>";
  const result = extract(before + heading + "<div>" + figure + "</div>" + img);
  expect(result.lead).toBe(serialize(before));
  expect(result.figure).toEqual({ html: serialize(figure), caption: "甲 & 乙" });
  expect(result.sections[0].bodyHtml).toBe(serialize(img));
});

/** 與公開頁相同的消毒與錨點處理。 */
const rendered = (html: string) => prepareForRender(html, false).html;
const titled = (title: string) => `<p><img src="/c.png" alt="趨勢圖" title="${title}"></p>`;

it("依滿版、前言與右欄的顯示寬度設定圖片 sizes，保留指定寬度及標題圖片", () => {
  const input = '<img src="/api/files/figure"><img src="/api/files/lead">'
    + '<img src="/api/files/fixed" width="320.5"><img src="https://example.com/a.png">'
    + '<h2>標題<img src="/api/files/heading"></h2><img src="/api/files/body">';
  const original = rendered(input);
  const result = extract(original);
  const images = (html: string) => DomUtils.getElementsByTagName("img", parseDocument(html));
  expect(images(result.figure!.html)[0].attribs.sizes).toBe("(min-width: 1208px) 1160px, (min-width: 641px) calc(100vw - 48px), calc(100vw - 28px)");
  const lead = images(result.lead);
  expect(lead[0].attribs.sizes).toBe("(min-width: 768px) 720px, (min-width: 641px) calc(100vw - 48px), calc(100vw - 40px)");
  expect(lead[1].attribs.sizes).toBe("(max-width: 320.5px) 100vw, 320.5px");
  expect(lead[2].attribs.sizes).toBeUndefined();
  expect(images(result.sections[0].headingHtml)[0].attribs.sizes).toBe(images(original)[4].attribs.sizes);
  expect(images(result.sections[0].bodyHtml)[0].attribs.sizes).toBe("(min-width: 1208px) 796px, (min-width: 861px) calc(100vw - 412px), (min-width: 641px) calc(100vw - 280px), calc(100vw - 40px)");
  expect(images(original)[0].attribs.sizes).toBe("(min-width: 1024px) 680px, calc(100vw - 48px)");
});

it("取圖後分段只剩空白時，標題併到圖表區並保留原錨點", () => {
  const { figure, sections } = extract(rendered(`<h2>成長</h2><p><img src="/c.png" alt="趨勢圖"></p><h2>意義</h2><p>內容</p>`));
  expect(figure?.headingHtml).toMatch(/^<h2 [^>]*id="[^"]+"[^>]*>/);
  expect(figure?.headingHtml).toContain(serialize("成長"));
  expect(sections).toHaveLength(1);
  expect(sections[0].headingHtml).toContain(serialize("意義"));

  const kept = extract(rendered(`<h2>成長</h2><p><img src="/c.png" alt="趨勢圖"></p><p>說明</p>`));
  expect(kept.figure?.headingHtml).toBeUndefined();
  expect(kept.sections).toHaveLength(1);
});

it.each([
  ["空段落", "<p></p>"], ["只有換行", "<p><br></p>"], ["只有空白", "<p>   </p>"], ["只有不換行空白", "<p>&nbsp;</p>"],
  ["多個空段落", "<p></p>\n<p><br /></p>"],
])("取圖後只剩%s時，標題同樣併到圖表區，不留下孤立標題", (_name, blank) => {
  const image = '<p><img src="/c.png" alt="趨勢圖"></p>';
  const { lead, figure, sections } = extract(`<h2>成長</h2>${image}${blank}<h2>意義</h2><p>內容</p>`);
  expect(figure?.headingHtml).toContain("成長");
  expect(sections).toHaveLength(1);
  expect(lead).toBe("");
  // 沒有下一個標題時也一樣
  expect(extract(`<h2>成長</h2>${image}${blank}`)).toMatchObject({ lead: "", sections: [] });
});

it("一般模式的圖片 title 轉成圖說，圖片本身不再帶 title，也不退回替代文字", () => {
  const { figure, sections } = extract(rendered(`${titled("曝光 &amp; 點擊 &lt;近三個月&gt;")}<h2>段落</h2>${titled("第二張")}`));
  expect(figure?.caption).toBe("曝光 & 點擊 <近三個月>");
  expect(figure?.html).toMatch(/^<figure><img[^>]*alt="[^"]+"[^>]*><figcaption>/);
  expect(figure?.html).not.toContain("title=");
  expect(sections[0].bodyHtml).toContain(`${serialize("<figcaption>第二張</figcaption>")}</figure>`);
  expect(sections[0].bodyHtml).not.toContain("title=");

  const plain = extract(rendered('<p><img src="/c.png" alt="趨勢圖"></p>'));
  expect(plain.figure?.caption).toBe("");
  expect(plain.figure?.html).not.toContain("figcaption");
});

it("已有 figcaption 時以它為準；和文字混排的圖片維持原樣", () => {
  const own = extract('<figure><img src="/c.png" title="次要"><figcaption>主要</figcaption></figure>');
  expect(own.figure?.caption).toBe("主要");
  expect(own.figure?.html.match(/figcaption/g)).toHaveLength(2);
  const mixed = splitContent('<p>前<img src="/c.png" title="提示">後</p>');
  expect(mixed.lead).toContain("title=");
  expect(mixed.lead).not.toContain("figcaption");
});

it("保留純圖片段落的連結與尺寸，混排時留下文字和其他媒體", () => {
  expect(extract(linked).figure).toEqual({ html: serialize(linked), caption: "" });
  const mixed = extract('<p>前<a href="/x">' + img + "</a>後</p>" + media);
  expect(mixed.figure?.html).toBe(serialize(img));
  expect(mixed.lead).toBe(serialize("<p>前後</p>" + media));
  expect(extract('<img src="data:image/png,xx">').figure).toBeNull();
});
