import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

const COLORS = {
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  black: [0, 0, 0],
  yellow: [255, 255, 0],
} as const;

type TestImage = { buffer: Buffer; width: number; height: number };
type CropGeometry = {
  stage: { width: number; height: number };
  crop: { x: number; y: number; width: number; height: number };
  natural: { width: number; height: number };
  matrix: { a: number; b: number; c: number; d: number; e: number; f: number };
  origin: { x: number; y: number };
};
type SavedCover = { buffer: Buffer; displayedSize: [number, number]; geometry: CropGeometry };

/** 四象限各一色，中央加黃色區塊，方便比對實際輸出的來源位置。 */
async function quadrantImage(width: number, height: number): Promise<TestImage> {
  const middleX = Math.floor(width / 2);
  const middleY = Math.floor(height / 2);
  const markSize = Math.max(4, Math.round(Math.min(width, height) * 0.12));
  const markLeft = Math.floor((width - markSize) / 2);
  const markTop = Math.floor((height - markSize) / 2);
  const quadrant = (left: number, top: number, blockWidth: number, blockHeight: number, color: readonly number[]) => ({
    input: { create: { width: blockWidth, height: blockHeight, channels: 3 as const, background: { r: color[0], g: color[1], b: color[2] } } },
    left,
    top,
  });
  const buffer = await sharp({ create: { width, height, channels: 3, background: "black" } })
    .composite([
      quadrant(0, 0, middleX, middleY, COLORS.red),
      quadrant(middleX, 0, width - middleX, middleY, COLORS.green),
      quadrant(0, middleY, middleX, height - middleY, COLORS.blue),
      quadrant(middleX, middleY, width - middleX, height - middleY, COLORS.black),
      quadrant(markLeft, markTop, markSize, markSize, COLORS.yellow),
    ])
    .png()
    .toBuffer();
  return { buffer, width, height };
}

async function transparentImage(size: number): Promise<Buffer> {
  const blockSize = Math.floor(size / 3);
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{
      input: { create: { width: blockSize, height: blockSize, channels: 4 as const, background: { r: 0, g: 255, b: 0, alpha: 1 } } },
      left: Math.floor((size - blockSize) / 2),
      top: Math.floor((size - blockSize) / 2),
    }])
    .png()
    .toBuffer();
}

async function readOutputSize(page: Page): Promise<[number, number]> {
  const output = page.getByTestId("crop-output-size");
  await expect(output).toBeVisible();
  const text = await output.innerText();
  const match = /(\d+)\s*[×x]\s*(\d+)/.exec(text);
  if (!match) throw new Error("裁切視窗沒有顯示輸出尺寸");
  return [Number(match[1]), Number(match[2])];
}

async function readCropGeometry(page: Page): Promise<CropGeometry> {
  const boxes = await readBoxes({ stage: page.getByTestId("crop-stage"), crop: page.getByTestId("crop-selection") });
  return page.evaluate((measured) => {
    const stage = document.querySelector<HTMLElement>('[data-testid="crop-stage"]');
    const selection = stage?.querySelector<HTMLElement>('[data-testid="crop-selection"]');
    const image = stage?.querySelector<HTMLImageElement>('[data-scope="image-cropper"][data-part="image"]');
    if (!stage || !selection || !image) throw new Error("找不到裁切舞台、裁切框或原圖");
    const style = getComputedStyle(image);
    const matrix = new DOMMatrixReadOnly(style.transform);
    const [originX, originY] = style.transformOrigin.split(" ").map((value) => Number.parseFloat(value));
    return {
      stage: { width: measured.stage.width, height: measured.stage.height },
      crop: {
        x: measured.crop.x - measured.stage.x,
        y: measured.crop.y - measured.stage.y,
        width: measured.crop.width,
        height: measured.crop.height,
      },
      natural: { width: image.naturalWidth, height: image.naturalHeight },
      matrix: { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: matrix.e, f: matrix.f },
      origin: { x: originX, y: originY },
    };
  }, boxes);
}

async function dragHandle(page: Page, testId: string, deltaX: number, deltaY: number) {
  const handle = page.getByTestId(testId);
  await expect(handle).toBeVisible();
  const { handle: box } = await readBoxes({ handle });
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 8 });
  await page.mouse.up();
}

async function resizeFreeCrop(page: Page) {
  const free = page.getByRole("button", { name: "自由" });
  await free.click();
  await expect(free).toHaveAttribute("aria-pressed", "true");
  const initial = await readBoxes({ stage: page.getByTestId("crop-stage"), crop: page.getByTestId("crop-selection") });
  const cornerDelta = Math.min(initial.stage.width, initial.stage.height) * 0.12;
  await dragHandle(page, "crop-handle-se", -cornerDelta, -cornerDelta);
  const afterCorner = await readBoxes({ stage: page.getByTestId("crop-stage"), crop: page.getByTestId("crop-selection") });
  expect(afterCorner.crop.width).toBeLessThan(initial.crop.width);
  expect(afterCorner.crop.height).toBeLessThan(initial.crop.height);
  const rightSpace = afterCorner.stage.x + afterCorner.stage.width - afterCorner.crop.x - afterCorner.crop.width;
  const sideDelta = Math.min(afterCorner.stage.width * 0.12, rightSpace * 0.7);
  expect(sideDelta).toBeGreaterThan(8);
  await dragHandle(page, "crop-handle-e", sideDelta, 0);
  const afterSide = await readBoxes({ stage: page.getByTestId("crop-stage"), crop: page.getByTestId("crop-selection") });
  expect(afterSide.crop.width).toBeGreaterThan(afterCorner.crop.width);
  expect(afterSide.crop.height).toBeCloseTo(afterCorner.crop.height, 0);
  const zoom = page.locator('input[type="range"][aria-label="縮放"]');
  await zoom.fill("2");
  await expect(zoom).toHaveValue("2");
  await expect(page.getByText("2.00x", { exact: true })).toBeVisible();
  const boxes = await readBoxes({ stage: page.getByTestId("crop-stage"), crop: page.getByTestId("crop-selection") });
  const panX = boxes.stage.x + boxes.stage.width / 2;
  const panY = boxes.stage.y + boxes.stage.height - 5;
  expect(panY).toBeGreaterThan(boxes.crop.y + boxes.crop.height);
  const beforePan = await readCropGeometry(page);
  await page.mouse.move(panX, panY);
  await page.mouse.down();
  await page.mouse.move(panX - 30, panY - 30, { steps: 6 });
  await page.mouse.up();
  const afterPan = await readCropGeometry(page);
  expect(Math.abs(afterPan.matrix.e - beforePan.matrix.e) + Math.abs(afterPan.matrix.f - beforePan.matrix.f)).toBeGreaterThan(1);
}

async function uploadCover(page: Page, file: TestImage, name: string, adjust?: () => Promise<void>): Promise<SavedCover> {
  await gotoSettled(page, "/admin/posts/new");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "上傳封面" }).click();
  await (await chooser).setFiles({ name, mimeType: "image/png", buffer: file.buffer });
  if (Math.min(file.width, file.height) < 1040) {
    const continueCrop = page.getByRole("button", { name: "繼續裁切" });
    await expect(continueCrop).toBeVisible();
    await continueCrop.click();
  }
  await expect(page.getByTestId("crop-stage")).toBeVisible();
  await expect(page.getByTestId("crop-selection")).toBeVisible();
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
  await adjust?.();
  const displayedSize = await readOutputSize(page);
  const geometry = await readCropGeometry(page);
  expect(geometry.stage.width / geometry.stage.height).toBeCloseTo(geometry.natural.width / geometry.natural.height, 2);
  const uploaded = page.waitForResponse((response) => response.url().endsWith("/api/uploads") && response.request().method() === "POST");
  await page.getByRole("button", { name: "套用並上傳" }).click();
  const response = await uploaded;
  expect(response.ok()).toBe(true);
  const payload = await response.json() as { data: { src: string } };
  await expect(page.getByAltText("封面預覽")).toBeVisible();
  const saved = await page.request.get(payload.data.src);
  expect(saved.ok()).toBe(true);
  return { buffer: await saved.body(), displayedSize, geometry };
}

function sourceColorAt(x: number, y: number, width: number, height: number): readonly number[] {
  const markSize = Math.max(4, Math.round(Math.min(width, height) * 0.12));
  const markLeft = Math.floor((width - markSize) / 2);
  const markTop = Math.floor((height - markSize) / 2);
  if (x >= markLeft && x < markLeft + markSize && y >= markTop && y < markTop + markSize) return COLORS.yellow;
  if (x < Math.floor(width / 2)) return y < Math.floor(height / 2) ? COLORS.red : COLORS.blue;
  return y < Math.floor(height / 2) ? COLORS.green : COLORS.black;
}

function sourcePoint(geometry: CropGeometry, xRatio: number, yRatio: number) {
  const x = geometry.crop.x + geometry.crop.width * xRatio;
  const y = geometry.crop.y + geometry.crop.height * yRatio;
  const { a, b, c, d, e, f } = geometry.matrix;
  const determinant = a * d - b * c;
  const transformedX = x - geometry.origin.x - e;
  const transformedY = y - geometry.origin.y - f;
  const imageX = (d * transformedX - c * transformedY) / determinant + geometry.origin.x;
  const imageY = (-b * transformedX + a * transformedY) / determinant + geometry.origin.y;
  return {
    x: Math.max(0, Math.min(geometry.natural.width - 1, (imageX / geometry.stage.width) * geometry.natural.width)),
    y: Math.max(0, Math.min(geometry.natural.height - 1, (imageY / geometry.stage.height) * geometry.natural.height)),
  };
}

/** 四角在平移後仍可能落在原象限，因此另比對黃色標記的中心位置與長寬。 */
function expectMarker(data: Buffer, width: number, height: number, geometry: CropGeometry) {
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      if (data[offset] < 200 || data[offset + 1] < 200 || data[offset + 2] > 55) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  expect(right).toBeGreaterThan(left);
  expect(bottom).toBeGreaterThan(top);
  const center = sourcePoint(geometry, (left + right + 1) / (2 * width), (top + bottom + 1) / (2 * height));
  expect(Math.abs(center.x - geometry.natural.width / 2)).toBeLessThan(4);
  expect(Math.abs(center.y - geometry.natural.height / 2)).toBeLessThan(4);
  expect(Math.abs((right - left) - (bottom - top))).toBeLessThan(4);
}

async function expectSavedPixels(saved: SavedCover) {
  const { data, info } = await sharp(saved.buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual(saved.displayedSize);
  expect(info.width / info.height).toBeCloseTo(saved.geometry.crop.width / saved.geometry.crop.height, 1);
  expectMarker(data, info.width, info.height, saved.geometry);
  const ratios = [[0.18, 0.18], [0.82, 0.18], [0.18, 0.82], [0.82, 0.82]] as const;
  for (const [xRatio, yRatio] of ratios) {
    const x = Math.min(info.width - 1, Math.floor(info.width * xRatio));
    const y = Math.min(info.height - 1, Math.floor(info.height * yRatio));
    const offset = (y * info.width + x) * 3;
    const actual = [...data.subarray(offset, offset + 3)];
    const point = sourcePoint(saved.geometry, xRatio, yRatio);
    const expected = sourceColorAt(Math.floor(point.x), Math.floor(point.y), saved.geometry.natural.width, saved.geometry.natural.height);
    expect(actual.every((value, channel) => Math.abs(value - expected[channel]) < 45), `輸出像素 ${x},${y} 未對應原圖裁切區`).toBe(true);
  }
}

async function testTransparentPng(page: Page) {
  const size = 1200;
  await gotoSettled(page, "/admin/posts/new");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "上傳封面" }).click();
  await (await chooser).setFiles({ name: "cover-transparent.png", mimeType: "image/png", buffer: await transparentImage(size) });
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
  const zoom = page.locator('input[type="range"][aria-label="縮放"]');
  await zoom.fill("2");
  await expect(zoom).toHaveValue("2");
  await expect(page.getByText("2.00x", { exact: true })).toBeVisible();
  const outputSize = await readOutputSize(page);
  expect(outputSize).toEqual([600, 600]);
  const uploaded = page.waitForResponse((response) => response.url().endsWith("/api/uploads") && response.request().method() === "POST");
  await page.getByRole("button", { name: "套用並上傳" }).click();
  const response = await uploaded;
  expect(response.ok()).toBe(true);
  const payload = await response.json() as { data: { src: string } };
  const saved = await page.request.get(payload.data.src);
  expect(saved.ok()).toBe(true);
  const { data, info } = await sharp(await saved.body()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual(outputSize);
  const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
  expect(alphaAt(5, 5)).toBe(0);
  expect(alphaAt(Math.floor(info.width / 2), Math.floor(info.height / 2))).toBe(255);
}

test.describe("封面裁切比例與尺寸", () => {
  for (const fixture of [
    { label: "橫式", width: 1600, height: 900 },
    { label: "直式", width: 900, height: 1600 },
    { label: "方形", width: 1200, height: 1200 },
  ]) {
    test(`${fixture.label}圖片可自由調整、放大平移，儲存畫面中的裁切區`, async ({ page }) => {
      const image = await quadrantImage(fixture.width, fixture.height);
      const saved = await uploadCover(page, image, `cover-${fixture.label}.png`, async () => {
        const initialSize = await readOutputSize(page);
        expect(initialSize).toEqual([Math.min(1040, fixture.width, fixture.height), Math.min(1040, fixture.width, fixture.height)]);
        await resizeFreeCrop(page);
      });
      await expectSavedPixels(saved);
    });
  }

  test("選原始比例保留整張圖片", async ({ page }) => {
    const image = await quadrantImage(700, 450);
    const saved = await uploadCover(page, image, "cover-original.png", async () => {
      await page.getByRole("button", { name: "原始比例" }).click();
      await expect(page.getByRole("button", { name: "原始比例" })).toHaveAttribute("aria-pressed", "true");
      expect(await readOutputSize(page)).toEqual([image.width, image.height]);
    });
    await expectSavedPixels(saved);
  });

  test("預設 1:1，輸出上限不會放大小圖", async ({ page }) => {
    const image = await quadrantImage(320, 200);
    const saved = await uploadCover(page, image, "cover-small.png", async () => {
      expect(await readOutputSize(page)).toEqual([200, 200]);
    });
    await expectSavedPixels(saved);
  });

  test("大圖預設輸出 1040×1040", async ({ page }) => {
    const image = await quadrantImage(1200, 1200);
    const saved = await uploadCover(page, image, "cover-large-square.png", async () => {
      expect(await readOutputSize(page)).toEqual([1040, 1040]);
    });
    await expectSavedPixels(saved);
  });

});

test.describe("封面裁切透明與縮放", () => {
  test("PNG 透明區保留，縮放滑桿更新輸出尺寸", async ({ page }) => {
    await testTransparentPng(page);
  });
});

async function openCrop(page: Page, image: TestImage) {
  await gotoSettled(page, "/admin/posts/new");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "上傳封面" }).click();
  await (await chooser).setFiles({ name: "cover.png", mimeType: "image/png", buffer: image.buffer });
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
}

test("桌機調整裁切框時看得到前台預覽", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openCrop(page, await quadrantImage(1200, 1200));
  await expect(page.getByTestId("crop-stage")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("crop-preview")).toBeInViewport({ ratio: 1 });
});

test.describe("手機觸控", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("單指拖曳邊角調整裁切框，雙指縮放圖片", async ({ page }) => {
    await openCrop(page, await quadrantImage(1200, 1200));
    await page.getByRole("button", { name: "自由" }).click();
    const client = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number }[]) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints });

    const { handle, before } = await readBoxes({ handle: page.getByTestId("crop-handle-se"), before: page.getByTestId("crop-selection") });
    const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await touch("touchStart", [start]);
    await touch("touchMove", [{ x: start.x - 40, y: start.y - 60 }]);
    await touch("touchEnd", []);
    await expect.poll(async () => (await readBoxes({ crop: page.getByTestId("crop-selection") })).crop.width).toBeCloseTo(before.width - 40, 0);
    const { crop } = await readBoxes({ crop: page.getByTestId("crop-selection") });
    expect(crop.height).toBeCloseTo(before.height - 60, 0);

    const center = { x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 };
    const pinch = (gap: number) => [{ x: center.x - gap, y: center.y }, { x: center.x + gap, y: center.y }];
    await touch("touchStart", pinch(30));
    await touch("touchMove", pinch(45));
    await touch("touchMove", pinch(60));
    await touch("touchEnd", []);
    await expect.poll(async () => Number(await page.getByLabel("縮放").inputValue())).toBeGreaterThan(1.5);
  });
});

test("放大平移後改變視窗大小，圖片位置不變且不留空白", async ({ page }) => {
  await openCrop(page, await quadrantImage(1200, 1200));
  await dragHandle(page, "crop-handle-sw", 120, -120);
  await page.getByLabel("縮放").fill("2");
  const { stage } = await readBoxes({ stage: page.getByTestId("crop-stage") });
  await page.mouse.move(stage.x + 20, stage.y + stage.height - 20);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width, stage.y + stage.height - 20, { steps: 8 });
  await page.mouse.up();
  const before = await readCropGeometry(page);
  expect(before.matrix.e).toBeGreaterThan(50);

  await page.setViewportSize({ width: 390, height: 500 });
  await expect.poll(async () => (await readCropGeometry(page)).stage.width).toBeLessThan(before.stage.width - 50);
  const offset = async () => { const after = await readCropGeometry(page); return after.matrix.e / after.stage.width; };
  await expect.poll(offset).toBeCloseTo(before.matrix.e / before.stage.width, 2);
});

test("極細長的圖以 1:1 裁切時不變形", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const saved = await uploadCover(page, await quadrantImage(2400, 200), "cover-banner.png", async () => {
    expect(await readOutputSize(page)).toEqual([200, 200]);
  });
  expect(saved.geometry.crop.width).toBeCloseTo(saved.geometry.crop.height, 0);
  await expectSavedPixels(saved);
});

/** 開發伺服器首次編譯讀取原圖的端點較久，先等回應再檢查視窗。 */
async function openRecrop(page: Page, name: string) {
  const source = page.waitForResponse((response) => response.url().endsWith("/source"));
  await page.getByRole("button", { name }).click();
  expect((await source).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
}

test("輸入 900×500 裁切，之後從原圖重新裁切成整張圖", async ({ page }) => {
  const image = await quadrantImage(1600, 1200);
  const saved = await uploadCover(page, image, "cover-size.png", async () => {
    await page.getByRole("button", { name: "自由" }).click();
    await page.getByLabel("裁切寬度（px）").fill("900");
    await page.getByLabel("裁切高度（px）").fill("500");
    await page.getByLabel("裁切高度（px）").blur();
    await expect(page.getByTestId("crop-output-size")).toHaveText("輸出尺寸 900×500");
  });
  expect(await sharp(saved.buffer).metadata()).toMatchObject({ width: 900, height: 500 });

  await openRecrop(page, "重新裁切");
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
  await page.getByRole("button", { name: "原始比例" }).click();
  expect(await readOutputSize(page)).toEqual([1600, 1200]);
  const uploaded = page.waitForResponse((response) => response.url().endsWith("/api/uploads") && response.request().method() === "POST");
  await page.getByRole("button", { name: "套用並上傳" }).click();
  const { data } = await (await uploaded).json() as { data: { src: string } };
  await expect(page.getByAltText("封面預覽")).toHaveAttribute("src", data.src);
});

test("媒體庫上傳大於 10MB 的原圖可裁切，並可從媒體庫重新裁切", async ({ page }) => {
  const name = `library-crop-${Date.now()}.png`;
  // 雜訊無法壓縮，2100×2100 的 PNG 約 13MB
  const buffer = await sharp({
    create: { width: 2100, height: 2100, channels: 3, background: "black", noise: { type: "gaussian", mean: 128, sigma: 60 } },
  }).png().toBuffer();
  expect(buffer.length).toBeGreaterThan(10 * 1024 * 1024);
  await gotoSettled(page, "/admin/media");
  await page.getByLabel("上傳媒體檔案").setInputFiles({ name, mimeType: "image/png", buffer });
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
  await page.getByRole("button", { name: "4:5" }).click();
  expect(await readOutputSize(page)).toEqual([1080, 1350]);
  await page.getByRole("button", { name: "套用並上傳" }).click();
  await expect(page.getByRole("status").filter({ hasText: `已上傳「${name}」` })).toBeVisible();

  const recrop = page.getByRole("button", { name: `重新裁切 ${name}` });
  await openRecrop(page, `重新裁切 ${name}`);
  await page.getByRole("button", { name: "取消" }).click();
  await expect(recrop).toBeFocused();
  await recrop.click();
  await expect(page.getByRole("button", { name: "套用並上傳" })).toBeEnabled();
  expect(await readOutputSize(page)).toEqual([1920, 1920]);
  await page.getByRole("button", { name: "套用並上傳" }).click();
  await expect(page.getByRole("button", { name: `重新裁切 ${name}` })).toHaveCount(2);
});
