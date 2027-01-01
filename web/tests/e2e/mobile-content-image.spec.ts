import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { waitForHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { gotoSettled } from "./helpers/streaming";

/** 以文字標示版本，截圖時看得出載入的是哪一張。 */
const chart = (width: number, height: number, label: string, color: string) => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/>`
  + `<text x="50%" y="50%" font-size="${Math.round(width / 10)}" text-anchor="middle" fill="white">${label}</text></svg>`,
)).png().toBuffer();

async function upload(page: Page, name: string, buffer: Buffer) {
  const response = await page.request.post("/api/uploads", {
    headers: SAME_ORIGIN, multipart: { file: { name, mimeType: "image/png", buffer } },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).data.src as string;
}

async function pickFromLibrary(page: Page, button: string, fileName: string) {
  await page.getByRole("button", { name: button }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox", { name: "搜尋圖片" }).fill(fileName);
  await dialog.getByRole("button", { name: "搜尋", exact: true }).click();
  await dialog.getByRole("button", { name: fileName }).click();
}

const currentPath = (page: Page) => page.locator("picture > img").first()
  .evaluate((image: HTMLImageElement) => (image.complete && image.currentSrc ? new URL(image.currentSrc).pathname : ""));

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("設定手機版與圖說後發布，375px 載入手機版、1280px 載入桌機版", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const key = Date.now();
  const [desktopName, mobileName] = [`desktop-${key}.png`, `mobile-${key}.png`];
  const desktop = await upload(page, desktopName, await chart(1600, 900, "DESKTOP", "#235347"));
  const mobile = await upload(page, mobileName, await chart(750, 1000, "MOBILE", "#7a3b1d"));
  const slug = `mobile-image-${key}`;
  let id = "";

  try {
    await gotoSettled(page, "/admin/posts/new");
    const title = page.locator("#post-title");
    await waitForHydrated(title);
    await title.fill(`手機版圖片 ${key}`);
    await page.locator("#post-slug").fill(slug);
    await page.locator("#post-excerpt").fill("摘要");
    const editor = page.locator(".tiptap.ProseMirror").first();
    await editor.fill("圖片之前的文字");
    await pickFromLibrary(page, "從媒體庫選擇內文圖片", desktopName);
    await page.getByLabel("替代文字", { exact: true }).fill("成長趨勢圖");
    await page.getByRole("button", { name: "插入到內容" }).click();

    await editor.locator(`img[src="${desktop}"]`).click();
    const panel = page.getByRole("group", { name: "圖片設定" });
    await panel.getByLabel("圖說").fill("近三個月的成長");
    await pickFromLibrary(page, "從媒體庫選擇：手機版圖片", mobileName);
    await expect(panel.getByRole("img", { name: "手機版圖片預覽" })).toHaveAttribute("src", mobile);
    // 置中後再截圖，固定在上方的工具列才不會蓋住面板
    await page.setViewportSize({ width: 1280, height: 1400 });
    await panel.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: testInfo.outputPath("editor-panel.png") });

    await page.getByRole("radio", { name: "已發佈" }).check();
    const saved = page.waitForResponse((res) => res.url().endsWith("/api/posts") && res.request().method() === "POST" && res.ok());
    await page.getByRole("button", { name: "儲存", exact: true }).click();
    id = (await (await saved).json()).data.id;

    // 重新開啟後設定仍在
    await gotoSettled(page, `/admin/posts/${id}`);
    const reopened = page.locator(".tiptap.ProseMirror").first().locator(`img[src="${desktop}"]`);
    await reopened.click();
    await expect(panel.getByLabel("圖說")).toHaveValue("近三個月的成長");
    await expect(panel.getByRole("img", { name: "手機版圖片預覽" })).toHaveAttribute("src", mobile);

    for (const layout of ["CLASSIC", "EDITORIAL", "NOTEBOOK", "V9"]) {
      await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
      for (const [width, expected] of [[375, mobile], [1280, desktop]] as const) {
        await page.setViewportSize({ width, height: 900 });
        await gotoSettled(page, `/blog/${slug}`);
        const figure = page.locator("figure").filter({ has: page.locator("picture") });
        await figure.scrollIntoViewIfNeeded();
        await expect.poll(() => currentPath(page), `${layout} ${width}`).toBe(expected);
        await expect(figure.locator("figcaption")).toHaveText("近三個月的成長");
        await expect.poll(() => overflow(page), `${layout} ${width}`).toBe(0);
        await figure.locator("figcaption").evaluate((element) => element.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: testInfo.outputPath(`post-${layout}-${width}.png`) });
      }
    }
  } finally {
    if (id) await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});

test("長文下方的圖片點選後，圖片設定在可視範圍內，不推動內文且鍵盤可到達", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  const key = Date.now();
  const src = await upload(page, `long-${key}.png`, await chart(800, 450, "LONG", "#235347"));
  const filler = "<p>長文段落</p>".repeat(40);
  const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug: `long-image-${key}`, title: `長文 ${key}`, excerpt: "摘要", status: "DRAFT",
    content: `${filler}<img src="${src}" alt="圖">${filler}`,
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;

  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoSettled(page, `/admin/posts/${id}`);
    const image = page.locator(".tiptap.ProseMirror").first().locator(`img[src="${src}"]`);
    await image.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const before = (await readBoxes({ image })).image.y;
    await image.click();

    const panel = page.getByRole("group", { name: "圖片設定" });
    await expect(panel.getByLabel("圖說")).toBeInViewport({ ratio: 1 });
    // 縮放套件在選取時加 1px 虛線框；面板不可讓圖片移動更多
    expect(Math.abs((await readBoxes({ image })).image.y - before)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: testInfo.outputPath("editor-long.png") });
    await page.keyboard.press("Tab");
    await expect(panel.getByLabel("圖說")).toBeFocused();
  } finally {
    await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});

test("案例頁滿版圖表與案例列表卡片在 375px 使用手機版", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const key = Date.now();
  const desktop = await upload(page, `case-desktop-${key}.png`, await chart(1600, 900, "DESKTOP", "#235347"));
  const mobile = await upload(page, `case-mobile-${key}.png`, await chart(750, 1000, "MOBILE", "#7a3b1d"));
  const industries = async () => (await (await page.request.get("/api/admin/industries")).json()).data as Array<{ id: string }>;
  if (!(await industries()).length) {
    await page.request.post("/api/admin/industries", { headers: SAME_ORIGIN, data: { name: "醫療服務", slug: "medical", enabled: true } });
  }
  const slug = `case-mobile-${key}`;
  const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug, title: `手機版案例 ${key}`, excerpt: "摘要", type: "CASE", status: "PUBLISHED", industryId: (await industries())[0].id,
    content: `<h2>成長</h2><img src="${desktop}" alt="成長趨勢圖" title="案例圖說" data-mobile-src="${mobile}" data-mobile-width="750" data-mobile-height="1000"><h2>意義</h2><p>內容</p>`,
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;

  try {
    for (const layout of ["CLASSIC", "EDITORIAL", "NOTEBOOK", "V9"]) {
      await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
      // V9 的搜尋卡片沿用文章的方形封面
      const pages = [["case", `/cases/${slug}`], ["case-list", "/cases"], ...(layout === "V9" ? [] : [["search", `/search?q=${key}`]])];
      for (const [width, expected] of [[375, mobile], [1280, desktop]] as const) {
        await page.setViewportSize({ width, height: 900 });
        for (const [name, path] of pages) {
          const label = `${layout} ${name} ${width}`;
          await gotoSettled(page, path);
          // 案例頁同時有主圖（非 V9）與內文圖
          const scope = name === "case" ? page.locator("article") : page.locator(`#main-content a[href="/cases/${slug}"]`);
          const images = scope.locator("picture > img");
          await expect(images.first()).toBeAttached();
          for (const image of await images.all()) {
            await image.evaluate((node) => node.scrollIntoView({ block: "center" }));
            await expect.poll(() => image.evaluate((node: HTMLImageElement) =>
              (node.complete && node.currentSrc ? new URL(node.currentSrc).pathname : "")), label).toBe(expected);
            // 實際顯示的寬高比：手機上依手機版比例；非 V9 的桌機圖框仍是 16:9
            if (width === 375 || layout !== "V9") {
              const { box } = await readBoxes({ box: image });
              expect(box.width / box.height, label).toBeCloseTo(width === 375 ? 750 / 1000 : 16 / 9, 1);
            }
          }
          await expect.poll(() => overflow(page), label).toBe(0);
          await page.screenshot({ path: testInfo.outputPath(`${layout}-${name}-${width}.png`) });
        }
      }
    }
  } finally {
    await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});
