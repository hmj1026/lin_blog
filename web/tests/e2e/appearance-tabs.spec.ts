/** 外觀與首頁的三個頁籤：共用草稿、精選更換、版型發布與捨棄、版面圖片、看位置、權限與版面寬度。 */
import { expect, test, type Page, type Response, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { suggestV9Homepage } from "../../src/modules/site-appearance/client";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { login, loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { focusWhenHydrated, pressWhenHydrated, waitForHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { discardHomepageDraft, latestHomepageRevision, restorePublicHomepage, savePageDraft } from "./helpers/page-drafts";
import { publishHomepage } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

// 首頁草稿是整站共用的單一資料，依序執行
test.describe.configure({ mode: "serial" });

const SAVED = { timeout: 15_000 };
const preview = (page: Page) => page.frameLocator("iframe[title='草稿預覽']");
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const layoutRadio = (page: Page, label: string) => page.getByRole("radio", { name: new RegExp(`^${label}`) });
const publishButton = (page: Page) => page.getByRole("button", { name: "發布", exact: true });

async function confirmPublish(page: Page) {
  await publishButton(page).click();
  await page.getByRole("dialog").getByRole("button", { name: "確認發布" }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible(SAVED);
}

async function publicAppearance() {
  const prisma = createPrismaClient(loadDatabaseUrl());
  return prisma.siteAppearance.findUnique({ where: { key: "default" } }).finally(() => prisma.$disconnect());
}

let since = 0;

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await discardHomepageDraft(page);
  since = await latestHomepageRevision(page);
});

test.afterEach(async ({ page }) => {
  // 測試中途可能換了帳號
  await page.context().clearCookies();
  await loginAsAdmin(page);
  await restorePublicHomepage(page, since);
});

test("鍵盤切換三個頁籤，輸入保留並寫入同一份草稿", async ({ page }) => {
  await gotoSettled(page, "/admin/appearance");
  await page.getByRole("button", { name: "編輯主視覺", exact: true }).click();
  const title = page.getByLabel("主視覺標題", { exact: true });
  await title.fill("切換頁籤不消失");

  await pressWhenHydrated(tab(page, "首頁"), "ArrowRight");
  await expect(tab(page, "版面圖片")).toBeFocused();
  await expect(tab(page, "首頁")).toHaveAttribute("aria-selected", "true");
  await pressWhenHydrated(tab(page, "版面圖片"), "Enter");
  await expect(page.getByRole("tabpanel", { name: "版面圖片" })).toBeVisible();
  await expect(page).toHaveURL(/\?tab=images$/);
  await tab(page, "版型").click();
  await expect(page.getByRole("tabpanel", { name: "版型" })).toBeVisible();
  await tab(page, "首頁").click();
  await expect(title).toHaveValue("切換頁籤不消失");

  await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
  await page.reload();
  await expect(title).toHaveValue("切換頁籤不消失");
});

test("更換第二篇精選，其他兩篇維持原位", async ({ page }) => {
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
    const categoryId = await create("/api/categories", {
      name: `頁籤${String(key).slice(-6)}`, slug: `tabs-${key}`, purpose: "PROFESSIONAL", showInNav: false, navOrder: 0,
    });
    const titles = ["甲", "乙", "丙", "丁"].map((name) => `頁籤精選${name}${String(key).slice(-6)}`);
    const postIds: string[] = [];
    for (const [index, title] of titles.entries()) {
      postIds.push(await create("/api/posts", {
        title, slug: `tabs-post-${key}-${index}`, excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED",
        publishedAt: new Date(Date.now() - 60_000).toISOString(), allowRawHtml: false, categoryIds: [categoryId], tagIds: [],
      }));
    }
    const sections = structuredClone(DEFAULT_HOMEPAGE.sections);
    Object.assign(sections.find((section) => section.key === "featured")!, { title: "精選", postIds: postIds.slice(0, 3) });
    await publishHomepage(page, { sections });
    since = await latestHomepageRevision(page);

    await gotoSettled(page, "/admin/appearance");
    await page.getByRole("button", { name: "編輯編輯精選", exact: true }).click();
    await page.getByRole("button", { name: `更換文章：${titles[1]}`, exact: true }).click();
    const picker = page.getByRole("group", { name: `更換${titles[1]}` });
    await picker.getByLabel("文章關鍵字").fill(titles[3]);
    await picker.getByRole("button", { name: "搜尋文章" }).click();
    await picker.getByRole("button", { name: `選擇${titles[3]}`, exact: true }).click();
    await expect(publishButton(page)).toBeEnabled(SAVED);

    const draft = (await (await page.request.get("/admin/preview/homepage?layout=EDITORIAL")).text());
    expect(draft).toContain(titles[3]);
    await publishButton(page).click();
    await expect(page.getByText("已發布", { exact: true })).toBeVisible(SAVED);
    const saved = (await publicAppearance())!.homeSections as Array<{ key: string; postIds: string[] }>;
    expect(saved.find((section) => section.key === "featured")!.postIds).toEqual([postIds[0], postIds[3], postIds[2]]);
  } finally {
    await restorePublicHomepage(page, since);
    for (const path of cleanup) await page.request.delete(path, { headers: SAME_ORIGIN });
  }
});

test("改選版型：預覽跟著換、捨棄後復原、發布後訪客才看到", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await publishHomepage(page, { layout: "CLASSIC" });
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const home = await visitor.newPage();
    await gotoSettled(page, "/admin/appearance?tab=layout");
    await layoutRadio(page, "筆記風").check();
    await expect(preview(page).locator("[data-site-layout='notebook']")).toBeVisible(SAVED);
    await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);

    await page.getByRole("button", { name: "捨棄草稿", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "確認捨棄" }).click();
    await expect(layoutRadio(page, "經典")).toBeChecked(SAVED);
    await expect(page.getByRole("tabpanel", { name: "版型" })).toBeVisible();

    await waitForHydrated(layoutRadio(page, "筆記風"));
    await layoutRadio(page, "筆記風").check();
    await expect(publishButton(page)).toBeEnabled(SAVED);
    await gotoSettled(home, "/");
    await expect(home.locator("[data-site-layout='classic']")).toBeVisible();
    await publishButton(page).click();
    await expect(page.getByRole("dialog")).toContainText("版型將由「經典」改為「筆記風」");
    await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();
    await confirmPublish(page);
    await gotoSettled(home, "/");
    await expect(home.locator("[data-site-layout='notebook']")).toBeVisible();
  } finally {
    await visitor.close();
    await publishHomepage(page, { layout: "CLASSIC" });
  }
});

test("版面圖片換圖只改草稿，發布後才公開", async ({ page }) => {
  test.setTimeout(90_000);
  const before = (await publicAppearance())?.placements ?? null;
  await gotoSettled(page, "/admin/appearance?tab=images");
  const card = page.getByRole("group", { name: "生活靈感區塊", exact: true });
  await waitForHydrated(card.getByRole("button", { name: "看位置" }));
  const buffer = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "green" } }).png().toBuffer();
  await card.locator("input[type='file']").setInputFiles({ name: `life-${Date.now()}.png`, mimeType: "image/png", buffer });
  const apply = page.getByRole("button", { name: "套用並上傳" });
  await apply.click();
  await card.getByLabel("替代文字").fill("E2E 生活照片");
  await expect(publishButton(page)).toBeEnabled(SAVED);
  expect((await publicAppearance())?.placements ?? null).toEqual(before);

  await publishButton(page).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible(SAVED);
  expect((await publicAppearance())!.placements).toMatchObject({ life: { alt: "E2E 生活照片" } });
});

test("看位置讓預覽換到對應頁面並捲到該處，找不到時說明", async ({ page }) => {
  const picture = { image: "/images/system.svg", alt: "示意圖", focus: { x: 50, y: 50 } };
  await savePageDraft(page, "homepage", {
    ...DEFAULT_HOMEPAGE, layout: "V9",
    sections: DEFAULT_HOMEPAGE.sections.map((section) => (
      section.key === "hero" ? { ...section, title: "主視覺", image: "/images/rituals.svg", imageAlt: "主視覺圖" } : section)),
    // 合作區塊有標題才顯示
    sectionExtras: { cta: { eyebrow: "", title: "一起聊聊", description: "", links: [] } },
    placements: { cta: picture, "blog-header": { ...picture, image: "", alt: "" } },
  });
  // 扣住首屏圖片，讓預覽的 load 晚於畫面可操作：捲動不可在 load 時被蓋回頂端
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/*rituals*", async (route) => {
    await held;
    await route.continue();
  });
  // 預覽的 load 被扣住時，後台頁的 load 也不會發生
  await page.goto("/admin/appearance?tab=images", { waitUntil: "domcontentloaded" });
  const card = (name: string) => page.getByRole("button", { name: `看位置：${name}`, exact: true });
  await waitForHydrated(card("合作區塊"));
  await page.getByRole("button", { name: "手機", exact: true }).click();
  await expect(preview(page).locator("[data-site-layout='v9']")).not.toHaveAttribute("inert", { timeout: 15_000 });

  /** 預覽捲到圖片上緣，扣掉固定頁首（或已到頁底）。 */
  const located = () => preview(page).locator("[data-placement='cta']").evaluate((element) => {
    const bottom = document.documentElement.scrollHeight - window.innerHeight;
    const header = document.querySelector(".v9-header")!.getBoundingClientRect().height;
    const wanted = Math.min(bottom, element.getBoundingClientRect().top + window.scrollY - header - 16);
    return window.scrollY > 0 && Math.abs(window.scrollY - wanted) < 2;
  });
  await card("合作區塊").click();
  await expect.poll(located).toBe(true);
  release();
  await expect.poll(() => preview(page).locator("body").evaluate(() => document.readyState)).toBe("complete");
  expect(await located()).toBe(true);

  await card("文章總覽頁首").click();
  await expect(page.locator("iframe[title='草稿預覽']")).toHaveAttribute("src", /view=blog/);
  await expect(page.getByRole("status").filter({ hasText: "預覽中找不到這個位置" })).toBeVisible(SAVED);
});

test("看位置的圖片避開固定頁首並暫時標示，訪客頁面沒有標示", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const run = `locate-${Date.now()}`;
  const prisma = createPrismaClient(loadDatabaseUrl());
  const placements = { life: { image: "/images/system.svg", alt: "示意圖", focus: { x: 50, y: 50 } } };
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    // 生活靈感區塊要有文章才顯示
    await prisma.category.create({ data: { slug: run, name: run, purpose: "LIFE" } });
    await prisma.post.create({ data: {
      title: run, slug: run, excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: new Date("2020-01-01"),
      categories: { connect: { slug: run } },
    } });
    await publishHomepage(page, { ...suggestV9Homepage(structuredClone(DEFAULT_HOMEPAGE)), placements });
    await gotoSettled(page, "/admin/appearance?tab=images");
    const button = page.getByRole("button", { name: "看位置：生活靈感區塊", exact: true });
    await waitForHydrated(button);
    const image = preview(page).locator("[data-placement='life']");

    for (const device of ["桌機", "手機"]) {
      await page.getByRole("button", { name: device, exact: true }).click();
      await expect(preview(page).locator("[data-site-layout='v9']")).not.toHaveAttribute("inert", { timeout: 15_000 });
      await button.click();
      await expect(image).toHaveAttribute("data-located", "");
      await expect(page.getByText("已在預覽中標示這張圖片。")).toBeAttached();
      const shown = await image.evaluate((element) => {
        const { top } = element.getBoundingClientRect();
        const mark = getComputedStyle(element, "::after");
        return {
          below: top - document.querySelector(".v9-header")!.getBoundingClientRect().bottom,
          inView: top < window.innerHeight, scrolled: window.scrollY > 0, border: parseFloat(mark.borderTopWidth), ring: mark.boxShadow,
        };
      });
      expect(shown).toMatchObject({ inView: true, scrolled: true });
      expect(shown.border).toBeGreaterThanOrEqual(4);
      expect(shown.below).toBeGreaterThanOrEqual(0);
      expect(shown.ring).toContain("inset");
      await expect(image).not.toHaveAttribute("data-located", { timeout: 8_000 });
    }

    const reader = await visitor.newPage();
    const sources: Array<{ type: string; text: Promise<string> }> = [];
    const collect = (response: Response) => {
      const type = response.request().resourceType();
      if (["document", "stylesheet", "script"].includes(type)) sources.push({ type, text: response.text() });
    };
    reader.on("response", collect);
    await reader.goto("/");
    // 載入後才到的回應沒有人等，頁面關閉時讀取會變成未處理的拒絕
    reader.off("response", collect);
    const texts = await Promise.all(sources.map(({ text }) => text));
    expect(sources.map(({ type }) => type)).toEqual(expect.arrayContaining(["document", "script"]));
    await expect(reader.locator("[data-placement='life']")).toBeAttached();
    await expect(reader.locator("[data-located]")).toHaveCount(0);
    expect(texts.filter((source) => source.includes("data-located"))).toEqual([]);
  } finally {
    await visitor.close();
    await prisma.post.deleteMany({ where: { slug: run } });
    await prisma.category.deleteMany({ where: { slug: run } });
    await prisma.$disconnect();
  }
});

test("看位置在寬畫面不捲動整頁，窄畫面切到預覽並把焦點移到切換鈕", async ({ page }) => {
  await gotoSettled(page, "/admin/appearance?tab=images");
  const button = page.getByRole("button", { name: "看位置：合作區塊", exact: true });
  await waitForHydrated(button);
  await expect(preview(page).getByRole("contentinfo")).toBeVisible(SAVED);
  // 點擊前先捲到定位，避免 Playwright 自動捲動混入差值
  await button.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await button.click();
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);

  await page.setViewportSize({ width: 375, height: 800 });
  await button.click();
  const toggle = page.getByRole("group", { name: "編輯或預覽" }).getByRole("button", { name: "預覽" });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});

test("只有草稿權限的人可以改版型，但不能發布",async ({ page, browser }) => {
  test.setTimeout(60_000);
  const email = `e2e-tabs-editor-${Date.now()}@example.com`;
  const password = "e2e-editor-pw-123";
  const prisma = createPrismaClient(loadDatabaseUrl());
  const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { key: "EDITOR" }, select: { id: true } })
    .finally(() => prisma.$disconnect());
  const created = await page.request.post("/api/users", { headers: SAME_ORIGIN, data: { email, password, name: "E2E 草稿編輯", roleId } });
  expect(created.ok(), await created.text()).toBe(true);
  const editor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const editorPage = await editor.newPage();
    await login(editorPage, email, password);
    await gotoSettled(editorPage, "/admin/appearance?tab=layout");
    await layoutRadio(editorPage, "筆記風").check();
    await expect(editorPage.getByText("草稿已儲存")).toBeVisible(SAVED);
    await expect(publishButton(editorPage)).toHaveCount(0);
    await expect(editorPage.getByText("發布需由管理者執行。")).toBeVisible();
    const { revision } = (await (await editorPage.request.get("/api/page-drafts/homepage")).json()).data;
    const response = await editorPage.request.post("/api/page-drafts/homepage/publish", { headers: SAME_ORIGIN, data: { revision } });
    expect(response.status()).toBe(403);
  } finally {
    await editor.close();
    await page.request.delete(`/api/users/${(await created.json()).data.id}`, { headers: SAME_ORIGIN });
  }
});

test("儲存衝突的提示在頁面下方也看得到，焦點留在原欄位", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(60_000);
  for (const width of [375, 1280]) {
    await discardHomepageDraft(page);
    await page.setViewportSize({ width, height: 800 });
    await gotoSettled(page, "/admin/appearance?tab=images");
    const alt = page.getByRole("group", { name: "合作區塊" });
    await expect(alt).toBeVisible();
    await waitForHydrated(tab(page, "版面圖片"));
    // 另一個人先存了草稿
    await savePageDraft(page, "homepage", DEFAULT_HOMEPAGE);
    await alt.scrollIntoViewIfNeeded();
    const upload = alt.getByRole("button", { name: /從媒體庫選擇/ });
    await focusWhenHydrated(upload);
    // 任何修改都會觸發自動儲存；版型改選在另一個頁籤，這裡改首頁開關
    await tab(page, "首頁").click();
    await page.getByRole("checkbox", { name: "電子報訂閱：顯示在頁尾" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "尚未覆蓋任何人的內容" });
    await expect(alert).toBeInViewport(SAVED);
    await expect(page.getByRole("checkbox", { name: "電子報訂閱：顯示在頁尾" })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath(`conflict-${width}.png`) });
    if (width === 1280) {
      const { notice, rail } = await readBoxes({ notice: page.locator("[data-conflict]"), rail: page.locator("aside.admin-rail") });
      expect(notice.x).toBeGreaterThanOrEqual(rail.x + rail.width);
      // 中心點沒有被其他元素蓋住
      expect(await page.locator("[data-conflict]").evaluate((element) => {
        const { x, y, width: w, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + w / 2, y + height / 2));
      })).toBe(true);
      const device = (name: string) => page.getByRole("button", { name, exact: true });
      const { mobile, desktop } = await readBoxes({ mobile: device("手機"), desktop: device("桌機") });
      expect(mobile.y).toBe(desktop.y);
    }
  }
});

test("衝突提示佔位：375px 捲到底時最後一個欄位完整露出", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await gotoSettled(page, "/admin/appearance?tab=images");
  await waitForHydrated(tab(page, "版面圖片"));
  await savePageDraft(page, "homepage", DEFAULT_HOMEPAGE);
  await tab(page, "首頁").click();
  await page.getByRole("checkbox", { name: "電子報訂閱：顯示在頁尾" }).click();
  const notice = page.locator("[data-conflict]");
  await expect(notice).toBeVisible(SAVED);

  const last = page.locator("main :is(input, textarea, select, button):visible:not([data-conflict] *)").last();
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const { field, cover } = await readBoxes({ field: last, cover: notice });
    expect(field.y + field.height).toBeLessThanOrEqual(cover.y);
  }).toPass({ timeout: 15_000 });
});

test("三個頁籤在手機與桌機寬度都沒有水平捲動", async ({ page }, testInfo: TestInfo) => {
  test.setTimeout(90_000);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [key, name] of [["home", "首頁"], ["images", "版面圖片"], ["layout", "版型"]]) {
      await gotoSettled(page, `/admin/appearance?tab=${key}`);
      await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
      await waitForHydrated(tab(page, name));
      if (width === 1280) await expect(preview(page).getByRole("contentinfo")).toBeVisible(SAVED);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} ${width}px`).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`${key}-${width}.png`), fullPage: true });
    }
  }
});
