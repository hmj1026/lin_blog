import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { gotoSettled } from "./helpers/streaming";

/** 上傳的圖片仍能在頁面中顯示，直接開啟時不會被當成網頁執行。 */

const upload = (page: Page, name: string, mimeType: string, buffer: Buffer, origin: string) =>
  page.request.post("/api/uploads", { headers: { origin }, multipart: { file: { name, mimeType, buffer } } });

test("直接開啟上傳的 webm 可以播放", async ({ page, baseURL }) => {
  await page.goto("/admin/media");
  // 由瀏覽器錄一段畫布當作影片，不需要在版控放二進位檔
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.start(50);
    for (let frame = 0; frame < 20; frame++) {
      context.fillStyle = frame % 2 ? "red" : "blue";
      context.fillRect(0, 0, 32, 32);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  const response = await upload(page, "a.webm", "video/webm", Buffer.from(bytes), baseURL!);
  expect(response.ok()).toBe(true);

  await page.goto((await response.json()).data.src);

  await expect.poll(() => page.evaluate(() => document.querySelector("video")?.videoWidth ?? 0)).toBe(32);
});

test("媒體庫可一次上傳多個檔案", async ({ page }) => {
  const prefix = `batch-${Date.now()}`;
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer();
  await gotoSettled(page, "/admin/media");

  await page.getByLabel("上傳媒體檔案").setInputFiles([
    { name: `${prefix}-1.png`, mimeType: "image/png", buffer: png },
    { name: `${prefix}-2.html`, mimeType: "text/html", buffer: Buffer.from("<p>x</p>") },
    { name: `${prefix}-3.png`, mimeType: "image/png", buffer: png },
  ]);

  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("已上傳 2 個檔案，1 個失敗。");
  await expect(alert).toContainText(`${prefix}-2.html`);
  await expect(page.getByRole("group", { name: `${prefix}-1.png 操作` })).toBeVisible();
  await expect(page.getByRole("group", { name: `${prefix}-3.png 操作` })).toBeVisible();
});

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
