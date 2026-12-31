import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { parseDocument, DomUtils } from "htmlparser2";
import { prepareForRender, sanitizeContentByMode } from "@/lib/content-pipeline";

const images = (html: string) => DomUtils.getElementsByTagName("img", parseDocument(html)).map(({ attribs }) => attribs);
const SRCSET = "/api/files/a?w=480 480w, /api/files/a?w=960 960w, /api/files/a?w=1600 1600w";

describe("一般內文圖片的多種尺寸", () => {
  it("上傳的圖片補上可選尺寸；第一張直接載入，其餘延後", () => {
    const [first, second] = images(prepareForRender('<p>一</p><img src="/api/files/a" alt="山 &gt; 海" /><img src="/api/files/b" />', false).html);

    expect(first).toMatchObject({ src: "/api/files/a", srcset: SRCSET, alt: "山 > 海" });
    expect(first.sizes).toMatch(/100vw/);
    expect(first.loading).toBeUndefined();
    expect(second).toMatchObject({ loading: "lazy", decoding: "async" });
  });

  it("前面已有主圖時，內文圖片全部延後載入", () => {
    const { html } = prepareForRender('<img src="/api/files/a" />', false, { lazyFirstImage: true });
    expect(images(html)[0].loading).toBe("lazy");
  });

  it("縮放過的圖片依設定的寬度選擇尺寸", () => {
    const [image] = images(prepareForRender('<img src="/api/files/a" width="400" />', false).html);
    expect(image).toMatchObject({ width: "400", sizes: "(max-width: 400px) 100vw, 400px" });
  });

  it.each([
    "https://example.com/a.png", "data:image/png;base64,AAAA", "/images/a.png", "/api/files/a?w=480", "/api/files/a/b",
    "https://example.com/api/files/a",
  ])("非本站上傳的圖片不變：%s", (src) => {
    const [image] = images(prepareForRender(`<img src="${src}" />`, false).html);
    expect(image).toEqual({ src });
  });

  it("使用者輸入的屬性仍會被清除，不放寬清理規則", () => {
    const input = '<img src="/api/files/a" srcset="https://evil.test/x 1w" sizes="1px" loading="eager" onerror="x" />';
    expect(sanitizeContentByMode(input, false)).toBe('<img src="/api/files/a" />');
    expect(images(prepareForRender(input, false).html)[0]).toMatchObject({ srcset: SRCSET });
  });

  it("原始 HTML 內文不變", () => {
    const html = '<img src="/api/files/a" width="400" />';
    expect(prepareForRender(html, true).html).toBe(html);
  });
});

it("前台只有未設定寬度的內文圖片才撐滿，不蓋掉編輯器設定的寬度", () => {
  const widths: string[] = [];
  postcss.parse(readFileSync("src/app/globals.css", "utf8")).walkAtRules("apply", (rule) => {
    const parent = rule.parent as postcss.Rule;
    if (/^\.wysiwyg img/.test(parent.selector) && /\bw-full\b/.test(rule.params)) widths.push(parent.selector);
  });
  expect(widths).toEqual([".wysiwyg img:not([width])"]);
});
