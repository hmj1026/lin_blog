import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

/** 上傳的圖片仍能在頁面中顯示，直接開啟時不會被當成網頁執行。 */

const upload = (page: Page, name: string, mimeType: string, buffer: Buffer, origin: string) =>
  page.request.post("/api/uploads", { headers: { origin }, multipart: { file: { name, mimeType, buffer } } });

test("PNG 與 SVG 可由 <img> 顯示，網頁類型拒收", async ({ page, baseURL }) => {
  const origin = baseURL!;
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" style="fill:red"/></svg>');
  const sources: string[] = [];
  for (const [name, type, buffer] of [["a.png", "image/png", png], ["a.svg", "image/svg+xml", svg]] as const) {
    const response = await upload(page, name, type, buffer, origin);
    expect(response.ok()).toBe(true);
    sources.push((await response.json()).data.src);
  }
  expect((await upload(page, "a.html", "text/html", Buffer.from("<p>x</p>"), origin)).status()).toBe(415);

  await page.goto("/admin/media");
  for (const src of sources) {
    const size = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth;
    }, src);
    expect(size).toBeGreaterThan(0);
  }

  const headers = (await page.request.get(sources[1])).headers();
  expect(headers["content-disposition"]).toContain("attachment");
  expect(headers["content-security-policy"]).toContain("sandbox");
});
