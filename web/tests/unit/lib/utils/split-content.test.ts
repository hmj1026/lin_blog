import { DomUtils, parseDocument } from "htmlparser2";
import { expect, it } from "vitest";
import { splitContent } from "@/lib/utils/split-content";

const img = '<img src="/a" alt="圖" srcset="/a 1x, /b 2x">';
const linked = '<p> <a href="/x">' + img + '</a> </p>';
const nested = "<blockquote><h2>引文</h2></blockquote><div><h2>內</h2></div><table><tr><td><h2>表</h2></td></tr></table>";
const media = '<iframe src="/x"></iframe><video controls src="/v"></video>';
const heading = '<h2 id="one">A <em>&amp; B</em></h2>';
const serialize = (html: string) => DomUtils.getOuterHTML(parseDocument(html));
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

it("保留純圖片段落的連結與尺寸，混排時留下文字和其他媒體", () => {
  expect(extract(linked).figure).toEqual({ html: serialize(linked), caption: "圖" });
  const mixed = extract('<p>前<a href="/x">' + img + "</a>後</p>" + media);
  expect(mixed.figure?.html).toBe(serialize(img));
  expect(mixed.lead).toBe(serialize("<p>前後</p>" + media));
  expect(extract('<img src="data:image/png,xx">').figure).toBeNull();
});
