import { expect, test, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

/** 上下緣各有一條色帶的正方形封面；被裁切時色帶會消失。 */
const squareCover = () => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="1040">
  <rect width="1040" height="1040" fill="#f3e3d3"/><rect width="1040" height="60" fill="#c0392b"/>
  <rect y="980" width="1040" height="60" fill="#2471a3"/><circle cx="520" cy="520" r="300" fill="#7d9d7a"/></svg>`)).png().toBuffer();

/** 首頁所有圖片的圖框尺寸（不受裝飾旋轉影響），以及瀏覽器實際載入的圖片寬度。 */
const readCovers = (page: Page) => page.locator("[data-flush-bottom] img").evaluateAll((images) =>
  (images as HTMLImageElement[]).map((image) => {
    const { offsetWidth: width, offsetHeight: height } = image.parentElement!;
    return {
      // 案例封面為 16:9，其餘 1:1
      width, height, expectedRatio: image.closest("a[href^='/cases/']") ? 16 / 9 : 1, objectFit: getComputedStyle(image).objectFit,
      ratio: image.naturalWidth / image.naturalHeight,
      loaded: Number(new URL(image.currentSrc || image.src).searchParams.get("w")),
    };
  }));

async function uploadCover(page: Page, name: string, buffer: Buffer): Promise<string> {
  const response = await page.request.post("/api/uploads", {
    headers: SAME_ORIGIN, multipart: { file: { name, mimeType: "image/png", buffer } },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).data.src;
}

async function uploadCovers(page: Page) {
  const square = await squareCover();
  const src = await uploadCover(page, "square.png", square);
  const portrait = await uploadCover(page, "portrait.png", await sharp(square).resize(520, 1040, { fit: "fill" }).toBuffer());
  const landscape = await uploadCover(page, "landscape.png", await sharp(square).resize(1040, 520, { fit: "fill" }).toBuffer());
  return [src, portrait, landscape] as const;
}

async function saveHomepage(page: Page, data: object) {
  const response = await page.request.put("/api/site-appearance/homepage", { headers: SAME_ORIGIN, data });
  expect(response.ok(), await response.text()).toBe(true);
}

async function checkLayouts(page: Page, testInfo: TestInfo) {
  for (const label of ["筆記風", "編輯風"]) {
    await page.goto("/admin/appearance");
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: `預覽「${label}」（開新分頁）` }).click();
    const preview = await popup;
    await expect(preview.locator("[data-flush-bottom]")).toBeVisible();
    for (const width of [320, 360, 390, 768, 1024, 1440]) {
      await preview.setViewportSize({ width, height: 900 });
      await gotoSettled(preview, "/");
      // 延遲載入的圖片要捲到才會下載
      for (const image of await preview.locator("[data-flush-bottom] img").all()) {
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
      }
      const covers = await readCovers(preview);
      expect(covers, `${label} ${width}px`).toHaveLength(10);
      expect(covers.some(({ ratio }) => ratio < 1)).toBe(true);
      expect(covers.some(({ ratio }) => ratio > 1)).toBe(true);
      for (const cover of covers) {
        expect(cover.objectFit).toBe("contain");
        // 圖框的寬高是取整數的像素，各容許約 1px 誤差
        expect(Math.abs(cover.width / cover.height - cover.expectedRatio), `${label} ${width}px ${JSON.stringify(cover)}`).toBeLessThanOrEqual(2 / cover.height);
        expect(cover.loaded, `${label} ${width}px 載入寬度`).toBeGreaterThanOrEqual(Math.floor(cover.width));
      }
      expect(await preview.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${label} ${width}px`).toBe(0);
      // 右欄留白等版面觀感無法用數值判斷，截圖附在報告供人工檢視
      await testInfo.attach(`${label}-${width}`, { body: await preview.screenshot({ fullPage: true }), contentType: "image/png" });
    }
    await preview.close();
  }
}

test("首頁所有圖片在各種寬度都完整顯示於圖框，不超出畫面，圖片夠清晰", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await loginAsAdmin(page);
  const key = Date.now();
  const cleanup: string[] = [];
  const create = async (path: string, data: object): Promise<string> => {
    const response = await page.request.post(path, { headers: SAME_ORIGIN, data });
    expect(response.ok(), await response.text()).toBe(true);
    const { id } = (await response.json()).data;
    cleanup.unshift(`${path}/${id}`);
    return id;
  };
  try {
    const [src, portrait, landscape] = await uploadCovers(page);
    const categoryIds: Record<string, string> = {};
    for (const [purpose, name] of [["PROFESSIONAL", "策略"], ["LIFE", "生活"]]) {
      categoryIds[purpose] = await create("/api/categories", {
        name: `${name}${String(key).slice(-6)}`, slug: `cover-${purpose.toLowerCase()}-${key}`, purpose, showInNav: false, navOrder: 0,
      });
    }
    const postIds: string[] = [];
    for (const [index, purpose] of ["PROFESSIONAL", "PROFESSIONAL", "PROFESSIONAL", "PROFESSIONAL", "LIFE", "LIFE", "LIFE"].entries()) {
      postIds.push(await create("/api/posts", {
        title: `行銷沒效果，先別急著找答案 ${index}`, slug: `cover-${key}-${index}`, excerpt: "摘要", content: "<p>內文</p>",
        status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000).toISOString(), allowRawHtml: false,
        coverImage: [portrait, landscape][index] ?? src, categoryIds: [categoryIds[purpose]], tagIds: [],
      }));
    }
    const industryId = await create("/api/admin/industries", { name: `產業${String(key).slice(-6)}`, slug: `cover-industry-${key}`, enabled: true });
    const caseId = await create("/api/posts", {
      type: "CASE", title: "匿名案例", slug: `cover-case-${key}`, excerpt: "摘要", content: "<p>內文</p>", industryId,
      status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000).toISOString(), allowRawHtml: false, coverImage: src,
    });
    const homepage = structuredClone(DEFAULT_HOMEPAGE);
    const section = (name: string) => homepage.sections.find((item) => item.key === name)!;
    Object.assign(section("hero"), { title: "首頁主標題", image: src, imageAlt: "主視覺" });
    Object.assign(section("about"), { title: "嗨", image: src, imageAlt: "個人照片" });
    section("cases").caseId = caseId;
    section("featured").postIds = postIds.slice(0, 3);
    Object.assign(section("latest"), { count: 1, categoryIds: [categoryIds.PROFESSIONAL] });
    Object.assign(section("life"), { count: 3, categoryIds: [categoryIds.LIFE] });
    await saveHomepage(page, homepage);

    await checkLayouts(page, testInfo);
  } finally {
    await saveHomepage(page, DEFAULT_HOMEPAGE);
    for (const path of cleanup) await page.request.delete(path, { headers: SAME_ORIGIN });
  }
});
