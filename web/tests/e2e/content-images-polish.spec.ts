import { expect, test, type Page } from "@playwright/test";
import type { Prisma } from "@prisma/client";
import sharp from "sharp";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { waitForHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { setPageSwitches } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

const image = (width: number, height: number, label: string, color: string) => sharp(Buffer.from(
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

async function previewLayout(page: Page, layout: string) {
  await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const editorOf = (page: Page) => page.locator(".tiptap.ProseMirror").first();

/**
 * 第 count 張圖出現在編輯區的當下（插入流程的同一個工作內，早於下一個畫面）記錄焦點與游標。
 * 事後才檢查會因時機而通過：焦點已在編輯區、DOM 游標卻還沒回來的期間，按鍵會整個遺失。
 */
function stateWhenInserted(page: Page, count: number) {
  return page.evaluate((count) => new Promise((resolve) => {
    new MutationObserver((_, observer) => {
      const editor = document.querySelector(".ProseMirror")!;
      const images = editor.querySelectorAll("img[src^='/api/files/']");
      if (images.length < count) return;
      observer.disconnect();
      const anchor = getSelection()?.anchorNode;
      const paragraph = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest("p");
      resolve({
        dialogOpen: Boolean(document.querySelector("dialog[open]")),
        focused: document.activeElement === editor,
        caretAfterImage: Boolean(paragraph && editor.contains(paragraph) && paragraph.previousElementSibling?.contains(images[count - 1])),
      });
    }).observe(document.body, { childList: true, subtree: true });
  }), count);
}

test("插入圖片後直接打字，圖片保留", async({ page }, testInfo) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  const name = `type-after-${Date.now()}.png`;
  const src = await upload(page, name, await image(800, 450, "TYPE", "#235347"));
  await gotoSettled(page, "/admin/posts/new");
  await waitForHydrated(page.locator("#post-title"));
  const editor = editorOf(page);
  await editor.click();
  await page.keyboard.type("AAA");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "從媒體庫選擇內文圖片" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox", { name: "搜尋圖片" }).fill(name);
  await dialog.getByRole("button", { name: "搜尋", exact: true }).click();
  await dialog.getByRole("button", { name }).click();
  // 圖片一出現就要能打字：視窗已關閉、焦點在編輯區、游標在圖片後方，不靠下一個畫面才補上
  const ready = { dialogOpen: false, focused: true, caretAfterImage: true };
  let inserted = stateWhenInserted(page, 1);
  await page.getByRole("button", { name: "插入到內容" }).click();
  expect(await inserted).toEqual(ready);
  await page.keyboard.type("BBB");

  await expect(editor.locator(`img[src="${src}"]`)).toHaveCount(1);
  await expect(editor).toContainText("BBB");

  /** 和使用者一樣按工具列按鈕選檔。 */
  const chooseFile = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "插入圖片" }).click();
    await (await chooser).setFiles(file);
  };

  // 上傳並裁切
  await chooseFile({ name: "uploaded.png", mimeType: "image/png", buffer: await image(800, 450, "UPLOAD", "#7a3b1d") });
  inserted = stateWhenInserted(page, 2);
  await page.getByRole("button", { name: "套用並上傳" }).click();
  expect(await inserted).toEqual(ready);
  await page.keyboard.type("CCC");

  // GIF 不裁切，直接上傳
  inserted = stateWhenInserted(page, 3);
  await chooseFile({ name: "moving.gif", mimeType: "image/gif", buffer: await sharp(await image(400, 300, "GIF", "#4f5945")).gif().toBuffer() });
  expect(await inserted).toEqual(ready);
  await page.keyboard.type("DDD");

  await expect(editor.locator("img[src^='/api/files/']")).toHaveCount(3);
  await expect(editor).toHaveText("AAABBBCCCDDD");
  await page.screenshot({ path: testInfo.outputPath("typed-after-insert.png"), fullPage: true });
});

for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 900 }]) {
  test(`${viewport.width}px 點選圖片時，工具列與圖片沒有被設定面板蓋住`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await loginAsAdmin(page);
    const key = Date.now();
    const src = await upload(page, `panel-${key}.png`, await image(800, 450, "PANEL", "#235347"));
    const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
      slug: `panel-${key}`, title: `面板 ${key}`, excerpt: "摘要", status: "DRAFT",
      content: `<p>圖片之前</p><img src="${src}" alt="圖">${"<p>長文段落</p>".repeat(30)}`,
    } });
    expect(created.ok()).toBeTruthy();
    const { id } = (await created.json()).data;

    try {
      await page.setViewportSize(viewport);
      await gotoSettled(page, `/admin/posts/${id}`);
      const picture = editorOf(page).locator(`img[src="${src}"]`);
      // 圖片載入前高度是 0，量到的位置不算數
      await expect.poll(() => picture.evaluate((node: HTMLImageElement) => node.complete && node.naturalHeight > 0)).toBe(true);
      const panel = page.getByRole("group", { name: "圖片設定" }).locator("..");
      // 工具列的第一顆與最後一顆按鈕
      const bold = page.getByRole("button", { name: "粗體" });
      const last = page.getByRole("button", { name: "從媒體庫選擇內文圖片" });
      const bar = page.getByTestId("post-form-action-bar");
      /** 把工具列捲到固定頁首正下方。 */
      const showToolbar = async () => {
        const boxes = await readBoxes({ bold, bar });
        await page.evaluate((top) => window.scrollBy({ top }), boxes.bold.y - boxes.bar.height - 4);
      };
      await showToolbar();
      await picture.click();
      await expect(panel).toBeInViewport({ ratio: 1 });
      await expect.poll(async () => {
        const boxes = await readBoxes({ picture, panel, bar });
        const top = Math.max(boxes.picture.y, boxes.bar.y + boxes.bar.height);
        return Math.min(boxes.picture.y + boxes.picture.height, boxes.panel.y) - top;
      }).toBeGreaterThanOrEqual(60);
      // 寬螢幕上工具列與所選圖片同時看得到
      if (viewport.width === 1280) {
        const boxes = await readBoxes({ bold, bar });
        expect(boxes.bold.y).toBeGreaterThanOrEqual(boxes.bar.y + boxes.bar.height);
      }
      await page.screenshot({ path: testInfo.outputPath(`panel-${viewport.width}.png`) });

      // 工具列本身沒有固定在上方：把它捲到固定頁首下方時，整個工具列都在面板之上
      await showToolbar();
      const after = await readBoxes({ bold, last, panel, bar });
      expect(after.bold.y).toBeGreaterThanOrEqual(after.bar.y + after.bar.height);
      expect(after.last.y + after.last.height).toBeLessThanOrEqual(after.panel.y);
      await page.screenshot({ path: testInfo.outputPath(`panel-toolbar-${viewport.width}.png`) });
    } finally {
      await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
    }
  });
}

test("從圖片設定面板上傳並裁切手機版圖片，裁切舞台顯示完整圖片且比例正確", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  const key = Date.now();
  const src = await upload(page, `crop-host-${key}.png`, await image(800, 450, "HOST", "#235347"));
  const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
    slug: `crop-panel-${key}`, title: `裁切 ${key}`, excerpt: "摘要", status: "DRAFT", content: `<img src="${src}" alt="圖">`,
  } });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()).data;

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoSettled(page, `/admin/posts/${id}`);
    await editorOf(page).locator(`img[src="${src}"]`).click();
    const panel = page.getByRole("group", { name: "圖片設定" });
    await panel.locator('input[type="file"]').setInputFiles({
      name: "phone.png", mimeType: "image/png", buffer: await image(800, 1200, "PHONE", "#7a3b1d"),
    });
    const stage = page.getByTestId("crop-stage");
    const picture = stage.locator("img");
    await expect(picture).toBeVisible();
    await expect.poll(async () => {
      const boxes = await readBoxes({ stage, picture });
      return Math.abs(boxes.stage.height - boxes.picture.height) + Math.abs(boxes.stage.width - boxes.picture.width);
    }).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("crop-from-panel.png") });

    await page.getByRole("button", { name: "正方形（1:1）" }).click();
    await page.getByRole("button", { name: "套用並上傳" }).click();
    const preview = panel.getByRole("img", { name: "手機版圖片預覽" });
    await expect.poll(() => preview.evaluate((node: HTMLImageElement) => node.naturalWidth / (node.naturalHeight || 1))).toBe(1);
    // 面板內的預覽圖仍是小的
    expect((await readBoxes({ preview })).preview.height).toBeLessThanOrEqual(96);
  } finally {
    await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});

test("V9 搜尋結果的案例圖框接近 16:9，案例圖表區塊深色底色與圖表相同", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await loginAsAdmin(page);
  await setPageSwitches(page, { showCases: true });
  const key = Date.now();
  const src = await upload(page, `search-${key}.png`, await image(1600, 900, "COVER", "#2b3329"));
  const industries = async () => (await (await page.request.get("/api/admin/industries")).json()).data as Array<{ id: string }>;
  if (!(await industries()).length) {
    await page.request.post("/api/admin/industries", { headers: SAME_ORIGIN, data: { name: "醫療服務", slug: "medical", enabled: true } });
  }
  const ids: string[] = [];
  const create = async (data: object) => {
    const response = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: { excerpt: "摘要", status: "PUBLISHED", coverImage: src, ...data } });
    expect(response.ok()).toBeTruthy();
    ids.push((await response.json()).data.id);
  };

  try {
    await create({
      slug: `polish-case-${key}`, title: `圖框${key} 案例`, type: "CASE", industryId: (await industries())[0].id,
      content: `<h2>成長</h2><img src="${src}" alt="成長趨勢圖" title="圖說"><h2>意義</h2><p>內容</p>`,
    });
    await create({ slug: `polish-article-${key}`, title: `圖框${key} 文章`, content: "<p>內容</p>" });
    await previewLayout(page, "V9");

    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, `/search?q=${encodeURIComponent(`圖框${key}`)}`);
      const coverOf = (slug: string) => page.locator(`#main-content a[href$="${slug}"] .v9-cover`);
      const boxes = await readBoxes({ caseCover: coverOf(`polish-case-${key}`), article: coverOf(`polish-article-${key}`) });
      expect(boxes.caseCover.width / boxes.caseCover.height, `${width}`).toBeCloseTo(16 / 9, 1);
      expect(boxes.article.width / boxes.article.height, `${width}`).toBeCloseTo(1, 1);
      await expect.poll(() => overflow(page)).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`search-${width}.png`) });
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await gotoSettled(page, `/cases/polish-case-${key}`);
      const figure = page.locator(".v9-case-figure").first();
      await expect(figure).toHaveCSS("background-color", "rgb(43, 51, 41)");
      await figure.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`case-${colorScheme}.png`) });
    }
  } finally {
    for (const id of ids) await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
  }
});

const ABOUT_SELECT = {
  showAbout: true, aboutTitle: true, aboutContent: true, aboutAllowRawHtml: true, aboutShowRawHtmlToc: true,
  aboutExcerpt: true, aboutPortrait: true, aboutPortraitAlt: true, aboutHideTitle: true,
} as const;

test("V9 關於我在 375px 為照片在上、米色底文字在下", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const prisma = createPrismaClient(loadDatabaseUrl());
  const original: Prisma.SiteSettingGetPayload<{ select: typeof ABOUT_SELECT }> =
    await prisma.siteSetting.upsert({ where: { key: "default" }, create: { key: "default" }, update: {}, select: ABOUT_SELECT });
  await loginAsAdmin(page);
  const portrait = await upload(page, `portrait-${Date.now()}.png`, await image(900, 1200, "PORTRAIT", "#4f5945"));

  try {
    await setPageSwitches(page, { showAbout: true });
    await previewLayout(page, "V9");
    const about = {
      showAbout: true, aboutTitle: "嗨，我是 E2E。", aboutContent: "<p>內文</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false,
      aboutExcerpt: "行銷工作者的簡短介紹。", aboutPortraitAlt: "站長", aboutHideTitle: false,
    };
    await prisma.siteSetting.update({ where: { key: "default" }, data: { ...about, aboutPortrait: portrait } });

    await page.setViewportSize({ width: 375, height: 812 });
    for (const [colorScheme, background] of [["light", "rgb(227, 218, 206)"], ["dark", "rgb(42, 38, 32)"]] as const) {
      await page.emulateMedia({ colorScheme });
      await gotoSettled(page, "/about");
      const heading = page.getByRole("heading", { level: 1, name: about.aboutTitle });
      const photo = page.getByRole("img", { name: "站長" });
      const boxes = await readBoxes({ heading, photo });
      expect(boxes.photo.y + boxes.photo.height).toBeLessThanOrEqual(boxes.heading.y);
      await expect(page.locator(".v9-abh")).toHaveCSS("background-color", background);
      // 畫面順序調換，朗讀（DOM）順序仍是標題在前
      expect(await heading.evaluate((node) => Boolean(node.compareDocumentPosition(
        document.querySelector(".v9-portrait")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      await expect.poll(() => overflow(page)).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`about-375-${colorScheme}.png`) });
    }

    await prisma.siteSetting.update({ where: { key: "default" }, data: { aboutPortrait: null } });
    await page.emulateMedia({ colorScheme: "light" });
    await gotoSettled(page, "/about");
    await expect(page.getByRole("heading", { level: 1, name: about.aboutTitle })).toBeVisible();
    await expect(page.locator(".v9-portrait")).toHaveCount(0);
    await expect.poll(() => overflow(page)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath("about-375-no-portrait.png") });
  } finally {
    await prisma.siteSetting.update({ where: { key: "default" }, data: original });
    await prisma.$disconnect();
  }
});
