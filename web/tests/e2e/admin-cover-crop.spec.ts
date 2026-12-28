import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const BLACK = [0, 0, 0];
const YELLOW = [255, 255, 0];

/** 四個象限各一色，正中央（長寬各半）為黃色：由輸出圖的角落顏色可判斷實際裁到哪裡。 */
async function testImage() {
  const block = (left: number, top: number, [r, g, b]: number[]) => ({
    input: { create: { width: 1200, height: 630, channels: 3 as const, background: { r, g, b } } },
    left,
    top,
  });
  return sharp({ create: { width: 2400, height: 1260, channels: 3, background: "black" } })
    .composite([block(0, 0, RED), block(1200, 0, GREEN), block(0, 630, BLUE), block(1200, 630, BLACK), block(600, 315, YELLOW)])
    .png()
    .toBuffer();
}

/** 上傳並裁切封面，回傳實際存入的圖片尺寸與四個角落（左上、右上、左下、右下）的顏色。 */
async function uploadCover(page: Page, adjust?: () => Promise<void>) {
  await gotoSettled(page, "/admin/posts/new");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "上傳封面" }).click();
  await (await chooser).setFiles({ name: "cover.png", mimeType: "image/png", buffer: await testImage() });
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
  await adjust?.();

  const uploaded = page.waitForResponse((r) => r.url().endsWith("/api/uploads") && r.request().method() === "POST");
  await page.getByRole("button", { name: "套用並上傳" }).click();
  const { data } = await (await uploaded).json();
  await expect(page.getByAltText("封面預覽")).toBeVisible();

  const file = await page.request.get(data.src);
  expect(file.ok()).toBe(true);
  const { data: pixels, info } = await sharp(await file.body()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...pixels.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  const [right, bottom] = [info.width - 20, info.height - 20];
  return { size: [info.width, info.height], corners: [at(20, 20), at(right, 20), at(20, bottom), at(right, bottom)] };
}

/** JPEG／WebP 為失真壓縮，容許少量色差。 */
function expectColors(actual: number[][], expected: number[][]) {
  const close = actual.map((color, i) => color.every((value, channel) => Math.abs(value - expected[i][channel]) < 40));
  expect(close, `角落顏色 ${JSON.stringify(actual)}`).toEqual([true, true, true, true]);
}

test.describe("封面裁切", () => {
  test("預設裁成 1:1，輸出 1040×1040", async ({ page }) => {
    const cover = await uploadCover(page);
    expect(cover.size).toEqual([1040, 1040]);
    expectColors(cover.corners, [RED, GREEN, BLUE, BLACK]);
  });

  test("選橫式比例時保留整張圖片", async ({ page }) => {
    const cover = await uploadCover(page, () => page.getByRole("button", { name: "橫式 1200×630" }).click());
    expect(cover.size).toEqual([1200, 630]);
    expectColors(cover.corners, [RED, GREEN, BLUE, BLACK]);
  });

  test("「自由」比例依裁切框輸出，不會拉伸圖片", async ({ page }) => {
    const cover = await uploadCover(page, async () => {
      await page.getByRole("button", { name: "自由" }).click();
      const { frame } = await readBoxes({ frame: page.getByTestId("cropper") });
      expect(frame.width / frame.height).toBeCloseTo(4 / 3, 1);
    });
    expect(cover.size).toEqual([1200, 900]);
    expectColors(cover.corners, [RED, GREEN, BLUE, BLACK]);
  });

  test("放大 2 倍時只留下中央區域", async ({ page }) => {
    const cover = await uploadCover(page, async () => {
      await page.locator('input[type="range"]').fill("2");
      await expect(page.getByText("2.00x")).toBeVisible();
    });
    expect(cover.size).toEqual([1040, 1040]);
    expectColors(cover.corners, [YELLOW, YELLOW, YELLOW, YELLOW]);
  });
});
