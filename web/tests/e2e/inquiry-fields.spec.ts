/** 依合作類型顯示的選填欄位：三種類型送出與後台、匯出，從服務項目頁詢問，服務下架，斷線與各種寬度。 */
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { Prisma } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { DEV_SERVER } from "./helpers/tags";
import { SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { waitForHydrated } from "./helpers/hydration";
import { prepareInquiryTypes } from "./helpers/inquiry-types";
import { readBoxes } from "./helpers/layout";
import { publishPage } from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

// 服務項目頁與表單開關都是整站共用的單一資料，依序執行
test.describe.configure({ mode: "serial" });

const SETTINGS = "/api/admin/inquiries/settings";
const prisma = createPrismaClient(loadDatabaseUrl());
const service = (id: string, name: string, enabled = true) => ({ id, name, summary: `${name}的說明`, items: ["項目"], enabled });
const servicesPage = (services: ReturnType<typeof service>[], published = true) => ({
  title: "E2E 服務", intro: "", caseId: "", seoTitle: "", seoDescription: "", ogImage: "", concerns: [], steps: [], published, services,
});
const OPEN = servicesPage([service("e2e-seo", "搜尋行銷"), service("e2e-ads", "數位廣告"), service("e2e-old", "停售服務", false)]);

let restore: () => Promise<void> = async () => undefined;

test.beforeAll(async ({ browser, baseURL }) => {
  const page = await prisma.sitePage.findUnique({ where: { key: "services" } });
  const draft = await prisma.pageDraft.findUnique({ where: { page: "services" } });
  const settings = await prisma.siteSetting.findUnique({ where: { key: "default" } });
  const restoreTypes = await prepareInquiryTypes(prisma, ["project", "lecture", "experience"]);
  restore = async () => {
    await prisma.siteSetting.updateMany({
      where: { key: "default" }, data: { showContact: settings?.showContact ?? false, showContactForm: settings?.showContactForm ?? false },
    });
    await prisma.contentRevision.deleteMany({ where: { resourceType: "services" } });
    await prisma.pageDraft.deleteMany({ where: { page: "services" } });
    await prisma.sitePage.deleteMany({ where: { key: "services" } });
    if (page) await prisma.sitePage.create({ data: { ...page, data: page.data ?? Prisma.DbNull } });
    if (draft) await prisma.pageDraft.create({ data: { ...draft, content: draft.content as Prisma.InputJsonValue } });
    await prisma.contactInquiry.deleteMany({ where: { email: { startsWith: "e2e-fields-" } } });
    await restoreTypes();
  };
  const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3000" });
  const admin = await context.newPage();
  expect((await admin.request.put(SETTINGS, { headers: SAME_ORIGIN, data: { showContact: true, showContactForm: true } })).ok()).toBeTruthy();
  await publishPage(admin, "services", OPEN);
  await context.close();
});

test.afterAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3000" });
  // 先經 API 下架，讓公開頁快取一併更新
  await publishPage(await context.newPage(), "services", { ...OPEN, published: false });
  await context.close();
  await restore();
  await prisma.$disconnect();
});

async function visit(browser: Browser, path: string, options: { width?: number; javaScriptEnabled?: boolean } = {}) {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] }, viewport: { width: options.width ?? 1280, height: 900 }, javaScriptEnabled: options.javaScriptEnabled,
  });
  await context.route(/googletagmanager\.com|connect\.facebook\.net/, (route) => route.abort());
  const page = await context.newPage();
  await page.goto(path);
  return { page, context };
}

const field = (page: Page, name: string) => page.getByLabel(new RegExp(`^${name}`));
const checked = (page: Page, name: string) => field(page, name).locator("option:checked");

async function fillShared(page: Page, name: string, email: string) {
  await waitForHydrated(page.getByLabel("稱呼"));
  await page.getByLabel("稱呼").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("內容").fill("想談合作");
  await page.getByRole("checkbox", { name: /我同意/ }).check();
}

async function send(page: Page) {
  await page.getByTestId("recaptcha-stub-token-e2e-pass").click();
  await page.getByRole("button", { name: "送出" }).click();
}

test("三種類型各送出一筆，後台詳情與匯出都看得到中文欄位", { tag: DEV_SERVER }, async ({ page, browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const cases: Array<{ slug: string; choose: [string, string][]; text?: [string, string]; csv: string }> = [
    { slug: "project", choose: [["想詢問的服務", "搜尋行銷"], ["每月行銷預算", "3–10 萬元"]], csv: "3–10 萬元" },
    { slug: "lecture", choose: [["講題方向", "SEO／AI 搜尋"]], text: ["預計日期與人數", "=3 月中，30 人"], csv: `"'=3 月中，30 人"` },
    { slug: "experience", choose: [["體驗類型", "空間或活動"]], text: ["希望的合作形式", "體驗後寫一篇文章"], csv: "體驗後寫一篇文章" },
  ];
  const unread = () => prisma.contactInquiry.count({ where: { status: "UNREAD", deletedAt: null, expiresAt: { gt: new Date() } } });
  const before = await unread();

  for (const { slug, choose, text } of cases) {
    await test.step(`訪客送出 ${slug}`, async () => {
      const visitor = await visit(browser, `/contact?type=${slug}`);
      await fillShared(visitor.page, `E2E ${slug} ${stamp}`, `e2e-fields-${slug}-${stamp}@example.test`);
      for (const [name, option] of choose) await field(visitor.page, name).selectOption({ label: option });
      if (text) await field(visitor.page, text[0]).fill(text[1]);
      await send(visitor.page);
      await expect(visitor.page).toHaveURL(/\/contact\/thanks$/);
      await visitor.context.close();
    });
  }
  expect(await unread()).toBe(before + 3);

  for (const { slug, choose, text } of cases) {
    const { id } = await prisma.contactInquiry.findFirstOrThrow({ where: { email: `e2e-fields-${slug}-${stamp}@example.test` } });
    await gotoSettled(page, `/admin/inquiries/${id}`);
    for (const [name, value] of text ? [...choose, text] : choose) {
      await expect(page.getByRole("main").locator("dl > div").filter({ hasText: name })).toContainText(value);
    }
  }

  await gotoSettled(page, "/admin/inquiries?status=UNREAD");
  await page.getByRole("button", { name: "匯出 CSV" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "確認匯出" }).click();
  const csv = await readFile(await (await download).path(), "utf8");
  for (const { csv: expected } of cases) expect(csv).toContain(expected);
});

test("改掉最後一組接案欄位後服務頁隱藏詢問連結，恢復後重新顯示", async ({ page, browser }) => {
  const projects = await prisma.inquiryType.findMany({ where: { enabled: true, deletedAt: null, fieldGroup: "PROJECT" } });
  const visitor = await visit(browser, "/services");
  const link = visitor.page.getByRole("link", { name: "詢問這項服務：數位廣告" });
  async function changeGroup(fieldGroup: "NONE" | "PROJECT") {
    for (const { id, name, slug, hint } of projects) {
      const response = await page.request.put(`/api/admin/inquiry-types/${id}`, {
        headers: SAME_ORIGIN, data: { name, slug, hint: hint ?? "", enabled: true, fieldGroup },
      });
      expect(response.ok()).toBeTruthy();
    }
  }
  try {
    await expect(link).toBeVisible();
    await changeGroup("NONE");
    await gotoSettled(visitor.page, "/services");
    await expect(visitor.page.getByTestId("services-page")).toBeVisible();
    await expect(link).toHaveCount(0);
  } finally {
    await changeGroup("PROJECT");
    await gotoSettled(visitor.page, "/services");
    await expect(link).toBeVisible();
    await visitor.context.close();
  }
});

test("從服務項目頁詢問：調整順序後仍選到同一項服務；已下架的舊連結改為還不確定", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await publishPage(page, "services", { ...OPEN, services: [...OPEN.services].reverse() });
  const visitor = await visit(browser, "/services");
  await visitor.page.getByRole("link", { name: "詢問這項服務：數位廣告" }).click();
  await expect(visitor.page).toHaveURL(/\/contact\?service=e2e-ads$/);
  await expect(checked(visitor.page, "邀約類型")).toHaveText("接案合作");
  await expect(checked(visitor.page, "想詢問的服務")).toHaveText("數位廣告");

  await visitor.page.goto("/contact?service=e2e-old");
  await expect(checked(visitor.page, "想詢問的服務")).toHaveText("還不確定");
  await expect(field(visitor.page, "想詢問的服務")).toHaveAccessibleDescription(/目前未提供/);
  await expect(field(visitor.page, "想詢問的服務").locator("option", { hasText: "停售服務" })).toHaveCount(0);
  await visitor.context.close();
});

test("填寫期間服務下架時不保存並請訪客重選；斷線時保留內容，恢復後送出", { tag: DEV_SERVER }, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const email = `e2e-fields-closed-${Date.now()}@example.test`;
  const saved = () => prisma.contactInquiry.findMany({ where: { email } });
  await publishPage(page, "services", OPEN);
  const { page: visitor, context } = await visit(browser, "/contact?service=e2e-ads");
  await fillShared(visitor, "E2E 下架", email);
  await field(visitor, "每月行銷預算").selectOption({ label: "還沒決定" });
  await publishPage(page, "services", { ...OPEN, services: OPEN.services.map((item) => (item.id === "e2e-ads" ? { ...item, enabled: false } : item)) });

  await send(visitor);
  await expect(field(visitor, "想詢問的服務")).toBeFocused();
  await expect(field(visitor, "想詢問的服務")).toHaveAccessibleDescription(/目前未提供，請重新選擇/);
  await expect(visitor.getByLabel("內容")).toHaveValue("想談合作");
  expect(await saved()).toEqual([]);

  await field(visitor, "想詢問的服務").selectOption({ label: "搜尋行銷" });
  await context.setOffline(true);
  await send(visitor);
  await expect(visitor.getByRole("status")).toContainText("暫時無法送出");
  await expect(visitor.getByLabel("稱呼")).toHaveValue("E2E 下架");
  await expect(checked(visitor, "每月行銷預算")).toHaveText("還沒決定");
  expect(await saved()).toEqual([]);

  await context.setOffline(false);
  await send(visitor);
  await expect(visitor).toHaveURL(/\/contact\/thanks$/);
  expect(await saved()).toMatchObject([{ details: { service: "e2e-seo", serviceName: "搜尋行銷", budget: "undecided" } }]);
  await context.close();
});

test("服務項目頁未公開時不顯示服務欄位；停用 JavaScript 時仍看得到預選結果", async ({ page, browser }) => {
  await publishPage(page, "services", OPEN);
  const plain = await visit(browser, "/contact?service=e2e-seo", { javaScriptEnabled: false });
  await expect(checked(plain.page, "想詢問的服務")).toHaveText("搜尋行銷");
  await expect(field(plain.page, "想詢問的服務")).toBeDisabled();
  await plain.context.close();

  await publishPage(page, "services", { ...OPEN, published: false });
  const visitor = await visit(browser, "/contact?type=project");
  await expect(field(visitor.page, "每月行銷預算")).toBeVisible();
  await expect(field(visitor.page, "想詢問的服務")).toHaveCount(0);
  await visitor.context.close();
});

test("640px 以下一欄、以上兩欄；輸入框文字與可點範圍足夠且不超出畫面", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await publishPage(page, "services", OPEN);
  for (const width of [375, 640, 641, 768, 1024, 1280]) {
    const { page: visitor, context } = await visit(browser, "/contact?service=e2e-old", { width });
    await waitForHydrated(field(visitor, "每月行銷預算"));
    const boxes = await readBoxes({
      name: visitor.getByLabel("稱呼"), email: visitor.getByLabel("Email"), type: visitor.getByLabel("邀約類型"),
      service: field(visitor, "想詢問的服務"), budget: field(visitor, "每月行銷預算"),
      consent: visitor.locator("label").filter({ hasText: "我同意" }), submit: visitor.getByRole("button", { name: "送出" }),
    });
    expect.soft(boxes.service.y === boxes.budget.y, `${width}px 選填欄位並排`).toBe(width > 640);
    expect.soft(boxes.name.y === boxes.email.y, `${width}px 共用欄位並排`).toBe(width > 640);
    expect.soft(Math.min(...Object.values(boxes).map(({ height }) => height)), `${width}px 可點範圍`).toBeGreaterThanOrEqual(44);
    const sizes = await visitor.locator("form").filter({ has: visitor.getByLabel("稱呼") }).locator("select, textarea, input:not([type='checkbox'])")
      .evaluateAll((elements) => elements.map((element) => parseFloat(getComputedStyle(element).fontSize)));
    expect.soft(Math.min(...sizes), `${width}px 文字大小`).toBeGreaterThanOrEqual(16);
    const overflow = await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect.soft(overflow, `${width}px 超出畫面`).toBeLessThanOrEqual(0);
    if (process.env.INQUIRY_SCREENSHOT_DIR) await visitor.screenshot({ path: `${process.env.INQUIRY_SCREENSHOT_DIR}/contact-${width}.png`, fullPage: true, caret: "initial" });
    await context.close();
  }
});
