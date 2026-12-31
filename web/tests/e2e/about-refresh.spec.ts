import { expect, test, type Page } from "@playwright/test";
import type { Prisma } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { SITE_LAYOUTS, type SiteLayout } from "../../src/modules/site-appearance/domain";
import { SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { readBoxes } from "./helpers/layout";
import { discardPageDraft } from "./helpers/page-drafts";
import { setPageSwitches } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

// 兩則測試改同一份站點設定，依序執行
test.describe.configure({ mode: "serial" });

const AUTOSAVE = { timeout: 15_000 };
const PAGE_TITLE = "E2E 關於我";
const SEO_TITLE = 'E2E 搜尋標題 "><script>window.__seo=1</script>';
const SEO_DESCRIPTION = 'E2E 搜尋說明 & "引號" <b>';
const CONTENT = `<h2>E2E 大標</h2><p><a href="#method">跳到方法</a></p><div style="height:1600px"></div><h2 id="method">E2E 方法</h2><div style="height:900px"></div>`;

const published = {
  aboutTitle: PAGE_TITLE, aboutContent: CONTENT, aboutAllowRawHtml: true, aboutShowRawHtmlToc: true,
  aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false,
};
/** 公開 API 不回傳「關於我」的文字，原始值直接讀資料庫，結束時原樣還原。 */
const ABOUT_SELECT = {
  showAbout: true, aboutTitle: true, aboutContent: true, aboutAllowRawHtml: true, aboutShowRawHtmlToc: true,
  aboutSeoTitle: true, aboutSeoDescription: true, aboutHideTitle: true,
} as const;
let original: Prisma.SiteSettingGetPayload<{ select: typeof ABOUT_SELECT }>;

async function ok(response: { ok(): boolean; status(): number; json(): Promise<{ data: unknown }> }, action: string) {
  expect(response.ok(), `${action}失敗：${response.status()}`).toBeTruthy();
  return (await response.json()).data;
}

const setShowAbout = (page: Page, showAbout: boolean) => setPageSwitches(page, { showAbout });

async function putAbout(page: Page, data: object) {
  await ok(await page.request.put("/api/site-settings/about", { data, headers: SAME_ORIGIN }), "儲存關於我");
}

const discardDraft = (page: Page) => discardPageDraft(page, "about");

/** 只替這個瀏覽器設定版型。 */
async function previewLayout(page: Page, layout: SiteLayout) {
  const response = await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
  expect(response.status()).toBe(303);
}

test.beforeAll(async () => {
  const prisma = createPrismaClient(loadDatabaseUrl());
  original = await prisma.siteSetting.upsert({ where: { key: "default" }, create: { key: "default" }, update: {}, select: ABOUT_SELECT });
  await prisma.$disconnect();
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto("http://localhost:3000/login");
  await discardDraft(page);
  const { showAbout, ...about } = original;
  await putAbout(page, about);
  await setShowAbout(page, showAbout);
  await page.close();
});

test("SEO 與隱藏標題區：草稿、預覽、發布，三種版型呈現", async ({ page }) => {
  test.setTimeout(180_000);
  await setShowAbout(page, true);
  await discardDraft(page);
  await putAbout(page, published);

  // 預設不隱藏：系統標題區照舊
  await previewLayout(page, SITE_LAYOUTS[0]);
  await gotoSettled(page, "/about");
  await expect(page.getByTestId("about-page").locator("header h1")).toHaveText(PAGE_TITLE);

  await gotoSettled(page, "/admin/about");
  const seoTitle = page.getByLabel("SEO 標題");
  await expect(seoTitle).toBeEnabled();
  await seoTitle.fill(SEO_TITLE);
  await page.getByLabel("SEO 說明").fill(SEO_DESCRIPTION);
  await page.getByRole("checkbox", { name: "隱藏頁面標題區" }).check();
  await expect(page.getByText("草稿已儲存")).toBeVisible(AUTOSAVE);
  // 原始 HTML 欄位另有自己的「預覽」
  await page.getByTestId("post-form-action-bar").getByRole("button", { name: "預覽" }).click();
  const preview = page.frameLocator("iframe[title='草稿預覽']");
  await expect(preview.getByRole("heading", { level: 1, name: PAGE_TITLE })).toHaveClass("sr-only", AUTOSAVE);
  await page.getByRole("dialog", { name: "預覽：關於我" }).getByRole("button", { name: "關閉" }).click();
  await page.getByRole("button", { name: "發布", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "確認發布的變更" });
  await expect(confirm).toContainText(`SEO 標題：（留空）改為「${SEO_TITLE}」`);
  await confirm.getByRole("button", { name: "確認發布" }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible(AUTOSAVE);

  for (const layout of SITE_LAYOUTS) {
    await previewLayout(page, layout);
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoSettled(page, "/about");
    await expect(page.locator(`[data-site-layout="${layout.toLowerCase()}"]`)).toBeVisible();

    await expect(page).toHaveTitle(SEO_TITLE);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", SEO_DESCRIPTION);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", SEO_TITLE);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", SEO_DESCRIPTION);
    expect(await page.evaluate(() => "__seo" in window)).toBe(false);

    await expect(page.locator("h1"), layout).toHaveCount(1);
    await expect(page.locator("h1")).toHaveText(PAGE_TITLE);
    await expect(page.locator("h1")).toHaveClass("sr-only");
    await expect(page.getByTestId("about-page").locator("header")).toHaveCount(0);

    // iframe 高度隨內容調整後，頁內錨點與系統目錄都能捲到目標
    const frame = page.locator("iframe[title='post-content']");
    await expect.poll(async () => (await readBoxes({ frame })).frame.height).toBeGreaterThan(2500);
    const content = page.frameLocator("iframe[title='post-content']");
    const scrolled = () => page.evaluate(() => window.scrollY);
    await content.getByRole("link", { name: "跳到方法" }).click();
    await expect.poll(scrolled).toBeGreaterThan(1200);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.getByRole("navigation", { name: "目錄" }).getByRole("button", { name: "E2E 方法" }).click();
    await expect.poll(scrolled).toBeGreaterThan(1200);

    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    }
  }
});

test("頁面未啟用時回 404，公開 API 不含關於我的文字", async ({ page, browser }) => {
  await setShowAbout(page, false);
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const visitor = await context.newPage();

  const response = await visitor.goto("/about");
  expect(response?.status()).toBe(404);
  expect(await response?.text()).not.toContain("E2E 搜尋");

  const settings = await ok(await visitor.request.get("/api/site-settings"), "讀取公開設定") as Record<string, unknown>;
  for (const field of ["aboutTitle", "aboutContent", "aboutSeoTitle", "aboutSeoDescription"]) {
    expect(settings).not.toHaveProperty(field);
  }
  await context.close();
});
