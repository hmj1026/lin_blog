import { render, waitFor } from "@testing-library/react";
import { DomUtils, parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { CaseCard } from "@/components/case-card";
import { ContentImage } from "@/components/content-image";
import type { TemplatePost } from "@/lib/frontend/template-post";
import { extractReferencedUploadIds } from "@/lib/media-reference-lock";
import { prepareForRender, sanitizeContentByMode } from "@/lib/content-pipeline";
import { toFrontendPost, type PostWithRelations } from "@/lib/frontend/post";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import { splitContent } from "@/lib/utils/split-content";
import { firstContentImage, resolveCaseCover } from "@/modules/posts/domain/case-cover";

const srcSet = (src: string) => `${src}?w=480 480w, ${src}?w=960 960w, ${src}?w=1600 1600w`;
const mobile = 'data-mobile-src="/api/files/m" data-mobile-width="750" data-mobile-height="1000"';
const image = `<img src="/api/files/a" alt="趨勢圖" ${mobile} />`;
const tags = (html: string, name: string) => DomUtils.getElementsByTagName(name, parseDocument(html)).map(({ attribs }) => attribs);
const rendered = (html: string) => prepareForRender(html, false).html;

describe("清理手機版屬性", () => {
  it.each([false, true])("本站上傳檔保留（原始 HTML 模式：%s）", (raw) => {
    const [img] = tags(sanitizeContentByMode(image, raw), "img");
    expect(img).toMatchObject({ "data-mobile-src": "/api/files/m", "data-mobile-width": "750", "data-mobile-height": "1000" });
  });

  it.each([
    "https://evil.test/a.png", "https://evil.test/api/files/m", "//evil.test/api/files/m", "javascript:alert(1)",
    "data:image/png;base64,AAAA", "/api/files/../secret", "/api/files/a/b", "/api/files/m?w=480", "/api/files/m#x", "",
  ])("其他值移除屬性、保留圖片：%s", (value) => {
    const input = `<img src="/api/files/a" data-mobile-src="${value}" data-mobile-width="750" data-mobile-height="1000" />`;
    for (const raw of [false, true]) {
      expect(tags(sanitizeContentByMode(input, raw), "img")).toEqual([{ src: "/api/files/a" }]);
    }
  });

  it("寬高只接受正整數；一般模式的警告判斷一致", () => {
    const input = '<img src="/api/files/a" data-mobile-src="/api/files/m" data-mobile-width="1e9" data-mobile-height="-1" />';
    expect(tags(sanitizeContentByMode(input, false), "img")).toEqual([{ src: "/api/files/a", "data-mobile-src": "/api/files/m" }]);
    expect(detectStrippedRichHtml(input)).toBe(true);
    expect(detectStrippedRichHtml(image)).toBe(false);
    expect(detectStrippedRichHtml('<img src="/a" data-mobile-src="https://evil.test/a.png">')).toBe(true);
  });
});

describe("顯示內文圖片", () => {
  it("包成 picture：640px 以下用手機版，兩版都有多種寬度，替代文字只有一份", () => {
    const html = rendered(`<p>前</p>${image}`);
    expect(html).toMatch(/<picture><source [^>]*><img [^>]*><\/picture>/);
    expect(tags(html, "source")).toEqual([{
      media: "(max-width: 640px)", srcset: srcSet("/api/files/m"), sizes: expect.any(String), width: "750", height: "1000",
    }]);
    expect(tags(html, "img")[0]).toMatchObject({ src: "/api/files/a", srcset: srcSet("/api/files/a"), alt: "趨勢圖" });
    expect(html.match(/alt=/g)).toHaveLength(1);
  });

  it("沒有尺寸時 source 不帶寬高；站外的桌機版也能換手機版", () => {
    const html = rendered('<img src="https://example.com/a.png" data-mobile-src="/api/files/m" />');
    expect(Object.keys(tags(html, "source")[0])).toEqual(["media", "sizes", "srcset"]);
    expect(tags(html, "img")[0].srcset).toBeUndefined();
    expect(html.endsWith("</picture>")).toBe(true);
  });

  it("沒有手機版的圖片輸出逐字不變", () => {
    expect(rendered('<img src="/api/files/a" alt="圖" />')).toBe(
      `<img decoding="async" sizes="(min-width: 1024px) 680px, calc(100vw - 48px)" srcset="${srcSet("/api/files/a")}" src="/api/files/a" alt="圖" />`,
    );
  });

  it("原始 HTML 內文不變", () => {
    expect(prepareForRender(image, true).html).toBe(image);
  });

  it("title 顯示為圖說，圖片不再帶 title；未設定時沒有圖說", () => {
    const html = rendered(`<img src="/api/files/a" alt="圖" title="近三個月 &amp; &lt;b&gt;" ${mobile}>`);
    expect(html).toMatch(/^<figure><picture><source [^>]*><img [^>]*><\/picture><figcaption>/);
    expect(DomUtils.textContent(DomUtils.getElementsByTagName("figcaption", parseDocument(html)))).toBe("近三個月 & <b>");
    expect(tags(html, "img")[0].title).toBeUndefined();
    expect(rendered(image)).not.toContain("figcaption");
  });

  it("加圖說時只改那張圖，其他中文段落與圖片逐字不變", () => {
    const body = (title: string) => `<p>中文段落<br />第二行 &amp; 其他</p><img src="/api/files/a" alt="趨勢圖"${title} /><p>後面的中文</p><img src="/api/files/b" alt="一般圖" />`;
    const plain = rendered(body(""));
    const image = /<img [^>]*src="\/api\/files\/a"[^>]*>/.exec(plain)![0];
    expect(rendered(body(' title="圖說文字"'))).toBe(
      plain.replace(image, `<figure>${image.replace(" />", ">")}<figcaption>圖說文字</figcaption></figure>`),
    );
  });

  it("圖說裡的 <、&、引號仍跳脫，不變成標籤", () => {
    const html = rendered('<img src="/api/files/a" title="中文 &lt;b&gt; &amp; &quot;引號&quot;" alt="圖">');
    expect(html).toContain('<figcaption>中文 &lt;b&gt; &amp; "引號"</figcaption>');
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("&#x");
  });

  it("案例頁分段後中文不變成數字實體", () => {
    const { lead, figure, sections } = splitContent(rendered(`<p>前言</p><h2>成長</h2><p>內容</p>${image}`), { extractFigure: true });
    expect(lead + figure?.html + sections.map(({ headingHtml, bodyHtml }) => headingHtml + bodyHtml).join("")).not.toContain("&#x");
    expect(lead).toBe("<p>前言</p>");
  });

  it("案例頁取出第一張圖時，picture 與圖說整組帶走", () => {
    const html = rendered(`<h2>成長</h2><img src="/api/files/a" alt="圖" title="圖說" ${mobile}><h2>意義</h2><p>內容</p>`);
    const { figure, sections } = splitContent(html, { extractFigure: true });
    expect(figure?.html).toMatch(/^<figure><picture><source [^>]*><img [^>]*><\/picture><figcaption>圖說<\/figcaption><\/figure>$/);
    expect(figure?.caption).toBe("圖說");
    expect(figure?.headingHtml).toContain("<h2");
    expect(sections).toHaveLength(1);
    expect(JSON.stringify(sections)).not.toContain("<source");

    const plain = splitContent(rendered(`<p>前${image}後</p>`), { extractFigure: true });
    expect(plain.figure?.html).toMatch(/^<picture><source [^>]*><img [^>]*><\/picture>$/);
    expect(plain.lead).not.toContain("picture");
  });

  it("分段只改桌機圖片的 sizes，手機版 source 與一般文章輸出不變", () => {
    const html = rendered(`${image}<h2>段落</h2>${image}`);
    const before = tags(html, "source");
    const { figure, sections } = splitContent(html, { extractFigure: true });
    expect(tags(figure!.html, "source")).toEqual([before[0]]);
    expect(tags(sections[0].bodyHtml, "source")).toEqual([before[1]]);
    expect(tags(figure!.html, "img")[0].sizes).toContain("1160px");
    expect(tags(sections[0].bodyHtml, "img")[0].sizes).toContain("796px");
    expect(tags(html, "img")[0].sizes).toBe("(min-width: 1024px) 680px, calc(100vw - 48px)");
  });
});

describe("案例卡片封面", () => {
  const withMobile = { image: "/api/files/a", alt: "趨勢圖", mobile: { src: "/api/files/m", width: 750, height: 1000 } };

  it("取自內文圖時帶手機版；不合規的值不帶", () => {
    expect(firstContentImage(image)).toEqual(withMobile);
    expect(firstContentImage('<img src="/b" data-mobile-src="https://evil.test/a.png">')).toEqual({ image: "/b", alt: "" });
  });

  it("另設封面時不變", () => {
    expect(resolveCaseCover({ coverImage: "/c.png", content: image })).toEqual({ image: "/c.png", alt: "" });
    expect(resolveCaseCover({ caseCoverImage: "/d.png", content: image })).toEqual({ image: "/d.png", alt: "" });
  });

  it("文章檢視資料帶 heroMobile；沒有時不出現這個欄位", () => {
    const post = (cover: unknown) => toFrontendPost({
      type: "CASE", title: "案例", categories: [], tags: [], createdAt: new Date(), publishedAt: null, caseInfo: { cover },
    } as unknown as PostWithRelations);
    expect(post(withMobile).heroMobile).toEqual(withMobile.mobile);
    expect(post({ image: "/b", alt: "" })).not.toHaveProperty("heroMobile");
  });

  it("前台圖片元件在有手機版時包成 picture", async () => {
    const { container } = render(<ContentImage src="/api/files/a" alt="圖" sizes="100vw" width={10} height={10} mobile={withMobile.mobile} />);
    await waitFor(() => expect(container.querySelector("picture > source")).not.toBeNull());
    const source = container.querySelector("source")!;
    expect(source.getAttribute("media")).toBe("(max-width: 640px)");
    expect(source.getAttribute("srcset")).toBe(srcSet("/api/files/m"));
    expect(source.getAttribute("width")).toBe("750");
    expect(container.querySelector("picture > img")?.getAttribute("alt")).toBe("圖");
  });
});

describe("非 V9 與 V9 的圖框", () => {
  const post = { slug: "c", title: "案例", excerpt: "摘要", tags: [], hero: "/api/files/a", heroAlt: "圖", showHero: true } as unknown as TemplatePost;
  const frame = (heroMobile?: TemplatePost["heroMobile"]) => {
    const { container, unmount } = render(<CaseCard post={{ ...post, heroMobile }} info={null} />);
    const element = container.querySelector<HTMLElement>(".aspect-video")!;
    const result = { marked: element.hasAttribute("data-mobile-frame"), style: element.getAttribute("style"), className: element.className };
    unmount();
    return result;
  };

  it("有手機版時圖框帶手機版比例；沒有時屬性與 class 不變", () => {
    const plain = frame();
    expect(plain).toMatchObject({ marked: false, style: null });
    expect(frame({ src: "/api/files/m", width: 750, height: 1000 }))
      .toEqual({ marked: true, style: "--mobile-ratio: 750 / 1000;", className: plain.className });
    expect(frame({ src: "/api/files/m" }).style).toBe("--mobile-ratio: 3 / 4;");
  });
});

it("手機版網址算媒體引用", () => {
  expect(extractReferencedUploadIds([sanitizeContentByMode(image, false)])).toEqual(["a", "m"]);
});
