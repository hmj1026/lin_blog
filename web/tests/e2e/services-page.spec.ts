/** 服務項目頁：未公開回應 404、三種版型的公開畫面與導覽、錨點、詢問連結，以及編輯與發布前檢查。 */
import { expect, test, type Page } from "@playwright/test";
import { Prisma } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { SITE_LAYOUTS } from "../../src/modules/site-appearance/domain";
import { SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { pressWhenHydrated, waitForHydrated } from "./helpers/hydration";
import { prepareInquiryTypes } from "./helpers/inquiry-types";
import { readBoxes } from "./helpers/layout";
import { discardPageDraft, publishPage } from "./helpers/page-drafts";
import { readableHomepage } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

// 服務項目與首頁導覽都是整站共用的單一資料，依序執行
test.describe.configure({ mode: "serial" });

const WIDTHS = [375, 768, 1024, 1280];
const SAVED = { timeout: 15_000 };
const prisma = createPrismaClient(loadDatabaseUrl());
const long = "很長的服務名稱用來檢查窄螢幕換行https://example.test/aaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const service = (id: string, name: string, enabled = true) => ({ id, name, summary: `${name}的說明`, items: ["項目一", "項目二"], enabled });
const CONTENT = {
  title: "E2E 服務項目", intro: "頁面說明", caseId: "", seoTitle: "", seoDescription: "", ogImage: "", published: true,
  services: [service("e2e-a", "策略"), service("e2e-b", long.slice(0, 60)), service("e2e-c", "廣告"), service("e2e-d", "自動化"), service("e2e-off", "停售服務", false)],
  concerns: [{ text: "沒有方向", serviceId: "e2e-d" }, { text: "沒人詢問", serviceId: "e2e-a" }],
  steps: [{ title: "了解需求", description: "說明目標" }, { title: "提出方案", description: "" }],
};

let restore: () => Promise<void> = async () => undefined;

async function setNavItem(page: Page, enabled: boolean) {
  const row = await prisma.siteAppearance.findUnique({ where: { key: "default" } });
  const { sections, navItems } = readableHomepage(row);
  const response = await page.request.put("/api/site-appearance/homepage", {
    headers: SAME_ORIGIN,
    data: {
      sections,
      navItems: navItems.map((item) => (item.key === "services" ? { key: "services", label: "服務項目", enabled } : item)),
    },
  });
  expect(response.ok(), `HTTP ${response.status()}`).toBeTruthy();
}

test.beforeAll(async () => {
  const page = await prisma.sitePage.findUnique({ where: { key: "services" } });
  const draft = await prisma.pageDraft.findUnique({ where: { page: "services" } });
  const settings = await prisma.siteSetting.findUnique({ where: { key: "default" } });
  const appearance = await prisma.siteAppearance.findUnique({ where: { key: "default" } });
  const showContact = settings?.showContact ?? false;
  const restoreTypes = await prepareInquiryTypes(prisma, ["project"]);
  restore = async () => {
    await restoreTypes();
    await prisma.siteSetting.update({ where: { key: "default" }, data: { showContact } });
    if (appearance) {
      const { homeSections, navItems } = appearance;
      await prisma.siteAppearance.update({
        where: { key: "default" }, data: { homeSections: homeSections ?? Prisma.DbNull, navItems: navItems ?? Prisma.DbNull },
      });
    } else {
      await prisma.siteAppearance.deleteMany({ where: { key: "default" } });
    }
    await prisma.contentRevision.deleteMany({ where: { resourceType: "services" } });
    await prisma.pageDraft.deleteMany({ where: { page: "services" } });
    await prisma.sitePage.deleteMany({ where: { key: "services" } });
    if (page) await prisma.sitePage.create({ data: { ...page, data: page.data ?? Prisma.DbNull } });
    if (draft) await prisma.pageDraft.create({ data: { ...draft, content: draft.content as Prisma.InputJsonValue } });
  };
  await prisma.siteSetting.upsert({ where: { key: "default" }, create: { key: "default", showContact: true }, update: { showContact: true } });
});

test.afterAll(async ({ browser, baseURL }) => {
  try {
    const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3000" });
    const page = await context.newPage();
    // 先經 API 下架，讓公開頁快取一併更新
    await publishPage(page, "services", { ...CONTENT, published: false });
    await setNavItem(page, false);
    await context.close();
  } finally {
    await restore();
    await prisma.$disconnect();
  }
});

test("未公開時回應 404，網站地圖與導覽都不列出", async ({ page }) => {
  await setNavItem(page, true);
  await publishPage(page, "services", { ...CONTENT, published: false });
  expect((await page.request.get("/services")).status()).toBe(404);
  expect(await (await page.request.get("/sitemap.xml")).text()).not.toContain("/services<");
  await gotoSettled(page, "/blog");
  await expect(page.getByRole("link", { name: "服務項目" })).toHaveCount(0);
});

for (const layout of SITE_LAYOUTS) {
  test(`${layout}：公開後依內容顯示並列入導覽，各種寬度不超出畫面`, async ({ page }) => {
    test.setTimeout(90_000);
    await setNavItem(page, true);
    await publishPage(page, "services", CONTENT);
    const response = await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
    expect(response.status()).toBe(303);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, "/services");
      const main = page.getByTestId("services-page");
      await expect(main.getByRole("heading", { level: 1, name: CONTENT.title })).toBeVisible();
      await expect(main.getByText("停售服務")).toHaveCount(0);
      await expect(main.getByRole("heading", { name: "精選案例" })).toHaveCount(0);
      const inquiry = main.getByRole("link", { name: "詢問這項服務：策略" });
      await expect(inquiry).toHaveAttribute("href", "/contact?service=e2e-a");
      const boxes = await readBoxes({ inquiry, concern: main.getByRole("link", { name: /沒有方向/ }) });
      expect.soft(Math.min(boxes.inquiry.height, boxes.concern.height), `${width}px 可點範圍`).toBeGreaterThanOrEqual(44);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(overflow, `${width}px 超出畫面`).toBeLessThanOrEqual(0);
    }
    await expect(page.getByRole("banner").getByRole("link", { name: "服務項目" })).toBeVisible();
    expect(await (await page.request.get("/sitemap.xml")).text()).toContain("/services<");
  });
}

test("停用 JavaScript 時，點困擾仍移到對應服務，標題不被頁首遮住", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  await publishPage(page, "services", CONTENT);
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      baseURL, javaScriptEnabled: false, storageState: { cookies: [], origins: [] }, viewport: { width, height: 700 },
    });
    const visitor = await context.newPage();
    await visitor.goto("/services");
    await visitor.getByRole("link", { name: /沒有方向/ }).click();
    await expect(visitor).toHaveURL(/#service-e2e-d$/);
    const heading = visitor.getByRole("heading", { level: 3, name: "自動化" });
    await expect(heading).toBeInViewport();
    const boxes = await readBoxes({ heading, header: visitor.getByRole("banner") });
    expect.soft(boxes.heading.y, `${width}px 標題被頁首遮住`).toBeGreaterThanOrEqual(boxes.header.y + boxes.header.height);
    await context.close();
  }
});

test("合作聯絡頁關閉時不顯示詢問連結", async ({ page }) => {
  await prisma.siteSetting.update({ where: { key: "default" }, data: { showContact: false } });
  try {
    // 發布會更新公開頁快取，才會讀到剛改的設定
    await publishPage(page, "services", CONTENT);
    await gotoSettled(page, "/services");
    await expect(page.getByRole("heading", { level: 3, name: "策略" })).toBeVisible();
    await expect(page.getByRole("link", { name: /詢問這項服務/ })).toHaveCount(0);
  } finally {
    await prisma.siteSetting.update({ where: { key: "default" }, data: { showContact: true } });
    await publishPage(page, "services", CONTENT);
  }
});

test("編輯：鍵盤排序、下架被引用的服務時不發布並移到該困擾，修正後才公開", async ({ page }) => {
  test.setTimeout(120_000);
  await publishPage(page, "services", CONTENT);
  await page.setViewportSize({ width: 768, height: 1024 });
  const published: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/services/publish")) published.push(request.url()); });
  try {
    await gotoSettled(page, "/admin/services");
    const services = page.getByRole("region", { name: "服務", exact: true });
    const down = services.getByRole("button", { name: "下移策略" });
    await pressWhenHydrated(down, "Enter");
    await expect(down).toBeFocused();
    await expect(services.getByRole("heading", { level: 3 }).nth(1)).toHaveText("策略");
    const { button } = await readBoxes({ button: down });
    expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
    // 發布過的服務只能下架
    await expect(services.getByRole("button", { name: "移除策略" })).toHaveCount(0);

    await services.getByRole("group", { name: "自動化" }).getByRole("checkbox", { name: "上架" }).uncheck();
    await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
    const publish = page.getByRole("button", { name: "發布", exact: true });
    await publish.click();
    const target = page.getByRole("group", { name: "第 1 個困擾" }).getByLabel("對應的服務");
    await expect(target).toBeFocused();
    await expect(target).toHaveAccessibleDescription(/已下架或不存在/);
    expect(published).toEqual([]);

    await target.selectOption({ label: "廣告" });
    await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
    expect(await (await page.request.get("/services")).text()).toContain("自動化的說明");
    await publish.click();
    const dialog = page.getByRole("dialog", { name: "確認發布的變更" });
    await expect(dialog).toContainText("下架服務：自動化");
    await dialog.getByRole("button", { name: /發布/ }).click();
    await expect.poll(async () => (await page.request.get("/services")).text(), SAVED).not.toContain("自動化的說明");
  } finally {
    await discardPageDraft(page, "services");
  }
});

test("新增服務取得固定識別碼，重新整理後仍在草稿", async ({ page }) => {
  await publishPage(page, "services", CONTENT);
  try {
    await gotoSettled(page, "/admin/services");
    const add = page.getByRole("button", { name: "新增服務" });
    await waitForHydrated(add);
    await add.click();
    const name = page.getByRole("group", { name: "第 6 項服務" }).getByLabel("名稱");
    await expect(name).toBeFocused();
    await name.fill("新服務");
    const id = await page.getByRole("group", { name: "新服務" }).getByLabel("名稱").getAttribute("id");
    expect(id).toMatch(/^service-[0-9a-f-]{36}-name$/);
    await expect(page.getByText("草稿已儲存")).toBeVisible(SAVED);
    await page.reload();
    await expect(page.locator(`[id="${id}"]`)).toHaveValue("新服務");
  } finally {
    await discardPageDraft(page, "services");
  }
});
