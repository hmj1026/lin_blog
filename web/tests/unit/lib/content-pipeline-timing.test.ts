import { describe, expect, it } from "vitest";
import { prepareForRender } from "@/lib/content-pipeline";

/** 草稿內容的上限附近。 */
const SIZE = 1_000_000;
const fill = (unit: string) => unit.repeat(Math.floor(SIZE / unit.length));

describe("渲染前處理的耗時與改寫結果", () => {
  // 上限刻意寬鬆：線性處理遠低於此，平方成長則超出許多
  it.each(Object.entries({
    "樣式區塊內大量未結束的 img": `<style>${fill("<img ")}</style>`,
    "樣式區塊內大量 img src=": `<style>${fill("<img src=")}</style>`,
    "樣式區塊內大量沒有結尾引號的 src": `<style>${fill('<img src="')}</style>`,
    "img 之後大量空白": `<style><img${" ".repeat(SIZE)}</style>`,
    "大量標題": fill("<h2>x</h2>"),
    "大量未結束的標題": fill("<h2>x"),
  }))("%s", (_name, html) => {
    const started = performance.now();
    prepareForRender(html, true);
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 60_000);

  it.each([
    ['<img src="uploads/a.png" alt="a">', '<img src="/uploads/a.png" alt="a">'],
    ["<img alt='b' src = 'uploads/b.png' />", "<img alt='b' src = '/uploads/b.png' />"],
    ['<img class="x" data-src="keep" src="/c.png"><img src="https://x.test/d.png">', '<img class="x" data-src="keep" src="/c.png"><img src="https://x.test/d.png">'],
    ['<img alt="1&gt;0" src="e.png">', '<img alt="1&gt;0" src="/e.png">'],
    ['<img\n  src="f.png"\n>', '<img\n  src="/f.png"\n>'],
  ])("圖片路徑改寫結果不變：%s", (input, expected) => {
    expect(prepareForRender(input, true).html).toBe(expected);
  });
});
