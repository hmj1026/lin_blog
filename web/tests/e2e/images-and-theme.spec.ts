import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

/** 公開頁依螢幕寬度載入合適的圖片，並在第一次繪製就顯示正確的深淺色。 */

test.describe.configure({ mode: "serial" });

let src = "";
let postPath = "";
let rawPath = "";
const created: string[] = [];

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginAsAdmin(page);
  const buffer = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#7d9d7a" } }).png().toBuffer();
  const uploaded = await page.request.post("/api/uploads", { headers: SAME_ORIGIN, multipart: { file: { name: "wide.png", mimeType: "image/png", buffer } } });
  expect(uploaded.ok(), await uploaded.text()).toBe(true);
  src = (await uploaded.json()).data.src;

  const key = Date.now();
  const publish = async (slug: string, data: object) => {
    const response = await page.request.post("/api/posts", {
      headers: SAME_ORIGIN,
      data: { slug, title: "圖片與深淺色", excerpt: "摘要", coverImage: src, status: "PUBLISHED", categoryIds: [], tagIds: [], ...data },
    });
    expect(response.ok(), await response.text()).toBe(true);
    created.push((await response.json()).data.id);
    return `/blog/${slug}`;
  };
  postPath = await publish(`images-${key}`, {
    content: `<p>前言</p><img src="${src}" alt="縮小的圖" width="400" /><p>內文</p><img src="${src}" alt="未縮小的圖" /><p>結尾</p>`,
  });
  rawPath = await publish(`images-raw-${key}`, {
    allowRawHtml: true, content: `<style>body { background: rgb(1, 2, 3); }</style><p>原始內容</p><img src="${src}" alt="原始圖" width="300" />`,
  });
  await context.close();
});

test.afterAll(async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginAsAdmin(page);
  for (const id of created) await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  await context.close();
});

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** 瀏覽器選用的圖片寬度。 */
async function loadedWidth(page: Page, alt: string) {
  const image = page.getByRole("img", { name: alt, exact: true });
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  return image.evaluate((node: HTMLImageElement) => Number(new URL(node.currentSrc).searchParams.get("w")));
}

for (const [width, expected] of [[375, 480], [768, 960], [1024, 960], [1280, 960]] as const) {
  test(`${width}px 載入合適大小的圖片，縮小過的圖依設定寬度顯示且不超出畫面`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await gotoSettled(page, postPath);

    const scaled = page.getByRole("img", { name: "縮小的圖", exact: true });
    const full = page.getByRole("img", { name: "未縮小的圖", exact: true });
    expect(await loadedWidth(page, "縮小的圖")).toBe(480);
    expect(await loadedWidth(page, "未縮小的圖")).toBe(expected);

    const boxes = await readBoxes({ scaled, full });
    if (width === 375) expect(boxes.scaled.width).toBeCloseTo(boxes.full.width, 0);
    else expect(boxes.scaled.width).toBeCloseTo(400, 0);
    // 含邊框，因此比例容許些微誤差
    expect(boxes.scaled.width / boxes.scaled.height).toBeCloseTo(2, 1);
    expect(boxes.full.x + boxes.full.width).toBeLessThanOrEqual(width);
    expect(await overflow(page)).toBe(0);
    await testInfo.attach(`post-${width}`, { body: await page.screenshot({ fullPage: true, path: testInfo.outputPath(`post-${width}.png`) }), contentType: "image/png" });
  });
}

test("首屏主圖優先載入，內文圖片接近時才載入", async ({ page }) => {
  const html = await (await page.request.get(postPath)).text();
  expect(html).toMatch(/<link rel="preload" as="image"[^>]*imageSrcSet="[^"]*w=480 480w/i);
  const loading = (alt: string) => page.getByRole("img", { name: alt, exact: true }).getAttribute("loading");
  await gotoSettled(page, postPath);
  expect(await loading("縮小的圖")).toBe("lazy");
  expect(await loading("未縮小的圖")).toBe("lazy");
});

test("圖片只提供固定的寬度，不放大；刪除後各種寬度都讀不到", async ({ page }) => {
  await loginAsAdmin(page);
  const buffer = await sharp({ create: { width: 600, height: 300, channels: 3, background: "red" } }).png().toBuffer();
  const uploaded = await page.request.post("/api/uploads", { headers: SAME_ORIGIN, multipart: { file: { name: "small.png", mimeType: "image/png", buffer } } });
  const file: string = (await uploaded.json()).data.src;
  const width = async (query: string) => (await sharp(await (await page.request.get(`${file}${query}`)).body()).metadata()).width;

  expect(await width("?w=480")).toBe(480);
  expect(await width("?w=960")).toBe(600);
  expect((await page.request.get(`${file}?w=500`)).status()).toBe(400);

  expect((await page.request.delete(`/api/uploads/${file.split("/").at(-1)}`, { headers: SAME_ORIGIN })).ok()).toBe(true);
  for (const query of ["", "?w=480", "?w=960"]) expect((await page.request.get(`${file}${query}`)).status()).toBe(404);
});

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DARK = "rgb(26, 24, 22)";

test.describe("停用指令碼", () => {
  test.use({ javaScriptEnabled: false });
  test("跟隨系統的深淺色", async ({ page }) => {
    // 頁面指令碼停用時仍可由測試工具讀取樣式
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(postPath);
    const dark = await background(page);
    const title = page.getByRole("heading", { level: 1 });
    const darkTitle = await title.evaluate((node) => getComputedStyle(node).color);

    await page.emulateMedia({ colorScheme: "light" });
    expect(await background(page)).not.toBe(dark);
    expect(await title.evaluate((node) => getComputedStyle(node).color)).not.toBe(darkTitle);
  });
});

/** 記錄 <html> 從一開始到 hydration 完成的每一次深淺色。 */
async function recordThemes(page: Page, stored: string | null) {
  await page.addInitScript((theme) => {
    if (theme) localStorage.setItem("lin-blog-theme", theme);
    const seen: string[] = [];
    Object.assign(window, { __themes: seen });
    new MutationObserver(() => {
      const root = document.documentElement;
      const current = root.classList.contains("dark") ? "dark" : root.classList.contains("light") ? "light" : "none";
      if (seen.at(-1) !== current) seen.push(current);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  }, stored);
  await gotoSettled(page, postPath);
  await expect(page.getByRole("button", { name: /切換主題/ }).first()).toBeEnabled();
  return page.evaluate(() => (window as unknown as { __themes: string[] }).__themes.filter((theme) => theme !== "none"));
}

for (const [name, system, stored, expected] of [
  ["系統為深色且未選擇", "dark", null, "dark"],
  ["系統為淺色且未選擇", "light", null, "light"],
  ["選過淺色後不受系統深色影響", "dark", "light", "light"],
  ["選過深色後不受系統淺色影響", "light", "dark", "dark"],
] as const) {
  test(`第一次繪製就是正確的深淺色，不會先閃過另一種：${name}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: system });
    const errors: string[] = [];
    page.on("console", (message) => { if (/hydrat/i.test(message.text())) errors.push(message.text()); });

    expect(await recordThemes(page, stored)).toEqual([expected]);
    expect(errors).toEqual([]);
    const isDark = await background(page);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(expected);
    if (expected === "light") expect(isDark).not.toBe(DARK);
  });
}

test("原始 HTML 內文的樣式與圖片不變", async ({ page }) => {
  const read = async (colorScheme: "light" | "dark") => {
    await page.emulateMedia({ colorScheme });
    await gotoSettled(page, rawPath);
    const frame = page.frameLocator("iframe[title='post-content']");
    const image = frame.getByRole("img", { name: "原始圖" });
    await expect(image).toBeAttached();
    return {
      background: await frame.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor),
      srcset: await image.getAttribute("srcset"),
    };
  };
  expect(await read("light")).toEqual({ background: "rgb(1, 2, 3)", srcset: null });
  expect(await read("dark")).toEqual({ background: "rgb(1, 2, 3)", srcset: null });
});

test("後台在系統為深色時維持淺色", async ({ page }) => {
  await loginAsAdmin(page);
  const read = async (colorScheme: "light" | "dark") => {
    await page.emulateMedia({ colorScheme });
    return page.locator(".admin-layout").evaluate((node) => {
      const { backgroundColor, color } = getComputedStyle(node);
      return { backgroundColor, color, scheme: getComputedStyle(document.documentElement).colorScheme };
    });
  };
  const light = await read("light");
  expect(light.scheme).toBe("light");
  expect(await read("dark")).toEqual(light);
});
