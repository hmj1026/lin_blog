import { expect, test, type Locator, type Page } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { SITE_LAYOUTS, type SiteLayout } from "../../src/modules/site-appearance/domain";
import { DEV_SERVER } from "./helpers/tags";
import { SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { gotoSettled } from "./helpers/streaming";

const PREFIX = "e2e-inner";
const prisma = createPrismaClient(loadDatabaseUrl());
const names = { work: "內頁測試專業", emptyWork: "內頁空白專業", life: "內頁測試生活", emptyLife: "內頁空白生活" };
let restore: () => Promise<void> = async () => undefined;

async function removeFixtures() {
  await prisma.postViewEvent.deleteMany({ where: { post: { slug: { startsWith: PREFIX } } } });
  await prisma.post.deleteMany({ where: { slug: { startsWith: PREFIX } } });
  await prisma.category.deleteMany({ where: { slug: { startsWith: PREFIX } } });
  await prisma.industry.deleteMany({ where: { slug: { startsWith: PREFIX } } });
}

test.beforeAll(async () => {
  await removeFixtures();
  const category = (slug: string, name: string, purpose: "PROFESSIONAL" | "LIFE" = "PROFESSIONAL") =>
    prisma.category.create({ data: { slug: `${PREFIX}-${slug}`, name, purpose } });
  const work = await category("work", names.work);
  await category("empty-work", names.emptyWork);
  const life = await category("life", names.life, "LIFE");
  await category("empty-life", names.emptyLife, "LIFE");
  const post = (slug: string, order: number, categoryId: string, type: "ARTICLE" | "CASE" = "ARTICLE") => prisma.post.create({
    data: {
      slug: `${PREFIX}-${slug}`, title: `內頁測試 ${slug}，一個比較長的標題用來檢查窄螢幕換行`, excerpt: "摘要", type,
      content: "<h2>小標</h2><p>內文與很長的網址 https://example.test/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa</p>",
      status: "PUBLISHED", publishedAt: new Date(Date.UTC(2000, 0, order)), categories: { connect: [{ id: categoryId }] },
    },
  });
  // 文章總覽每頁十篇，十一篇一定有第二頁
  for (let order = 1; order <= 11; order++) await post(`work-${order}`, order, work.id);
  await post("life", 1, life.id);
  await post("case", 1, work.id, "CASE");
  const industry = await prisma.industry.upsert({
    where: { slug: `${PREFIX}-industry` }, update: {},
    create: { id: "ce2einnerindustry", slug: `${PREFIX}-industry`, name: "內頁測試產業" },
  });
  await prisma.post.update({
    where: { slug: `${PREFIX}-case` },
    data: {
      industryId: industry.id,
      metrics: [{ name: "一個比較長的指標名稱用來檢查換行", value: "18.7 萬", period: "2026", basis: "後台", sourceNote: "", public: true }],
    },
  });

  const settings = await prisma.siteSetting.findUnique({ where: { key: "default" } });
  const collaboration = await prisma.sitePage.findUnique({ where: { key: "collaboration" } });
  // 聯絡頁不設標題，以預設的「合作聯絡」顯示
  const shown = { showAbout: true, showContact: true, showContactForm: true, contactTitle: null, aboutContent: "<p>關於內容</p>" };
  await prisma.siteSetting.upsert({ where: { key: "default" }, create: { key: "default", ...shown }, update: shown });
  const page = { title: "合作邀約", content: "<p>合作內容</p>", published: true };
  await prisma.sitePage.upsert({ where: { key: "collaboration" }, create: { key: "collaboration", ...page }, update: page });
  restore = async () => {
    await prisma.siteSetting.update({
      where: { key: "default" },
      data: {
        showAbout: settings?.showAbout ?? false, showContact: settings?.showContact ?? false,
        showContactForm: settings?.showContactForm ?? false, contactTitle: settings?.contactTitle ?? null,
        aboutContent: settings?.aboutContent ?? null,
      },
    });
    if (collaboration) {
      const { title, content, published } = collaboration;
      await prisma.sitePage.update({ where: { key: "collaboration" }, data: { title, content, published } });
    }
    else await prisma.sitePage.delete({ where: { key: "collaboration" } });
  };
});

test.afterAll(async () => {
  await prisma.contactInquiry.deleteMany({ where: { email: { startsWith: PREFIX } } });
  await removeFixtures();
  await restore();
  await prisma.$disconnect();
});

/** 只替這個瀏覽器設定版型預覽。 */
async function preview(page: Page, layout: SiteLayout) {
  const response = await page.request.post("/api/preview/layout", {
    form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
}

const style = (locator: Locator, property: string) =>
  locator.first().evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

/** 文字與實際底色（往外找到第一個不透明的底色）的對比。 */
function contrast(locator: Locator) {
  return locator.first().evaluate((element) => {
    // 內建色是 oklch(…)，由瀏覽器換算成 0–255
    const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    const parse = (value: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
      return { rgb: [r, g, b], alpha: alpha / 255 };
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((n) => (n / 255 <= 0.03928 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let node: Element | null = element;
    let background = [255, 255, 255];
    for (; node; node = node.parentElement) {
      const found = parse(getComputedStyle(node).backgroundColor);
      if (found.alpha > 0.5) { background = found.rgb; break; }
    }
    const [low, high] = [luminance(parse(getComputedStyle(element).color).rgb), luminance(background)].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
  });
}

/** 元素的某個顏色屬性是否等於版型變數。 */
function usesVar(locator: Locator, variable: string, property = "color") {
  return locator.first().evaluate((element, [name, target]) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    // 深色頁尾另有自己的變數，探針放在元素旁才會取到同一組值
    element.parentElement!.append(probe);
    // color-mix 的結果是 color(srgb …)，十六進位變數是 rgb(…)；統一換成 0–255 比較
    const channels = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3)
      .map((n) => Math.round(Number(n) * (value.startsWith("color(") ? 255 : 1))).join();
    const same = channels(getComputedStyle(probe).color) === channels(getComputedStyle(element).getPropertyValue(target));
    probe.remove();
    return same;
  }, [variable, property]);
}

async function setScheme(page: Page, scheme: "light" | "dark") {
  // 減少動態偏好會停用過渡效果，避免讀到切換中的顏色
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
}

for (const layout of SITE_LAYOUTS) {
  test(`${layout}：文章總覽與生活文章的篩選不列空分類`, async ({ page }) => {
    await preview(page, layout);
    await gotoSettled(page, "/blog");
    const main = page.locator("#main-content");
    await expect(main.getByRole("link", { name: names.work, exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: names.emptyWork, exact: true })).toHaveCount(0);
    await gotoSettled(page, "/life");
    const filters = page.getByRole("navigation", { name: "生活分類" });
    await expect(filters.getByRole("link", { name: names.life })).toBeVisible();
    await expect(filters.getByRole("link", { name: names.emptyLife })).toHaveCount(0);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`筆記風${scheme}：目前的分頁與篩選看得清楚，且不只靠顏色`, async ({ page }) => {
    await preview(page, "NOTEBOOK");
    await gotoSettled(page, "/blog?page=2");
    await setScheme(page, scheme);
    const current = page.getByRole("navigation", { name: "分頁導覽" }).locator('[aria-current="page"]');
    await expect.poll(() => contrast(current)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => style(current, "text-decoration-line")).toBe("underline");
    const chip = page.locator("#main-content a[aria-current]", { hasText: "全部分類" });
    await expect.poll(() => contrast(chip)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => style(chip, "text-decoration-line")).toBe("underline");
  });

  test(`筆記風${scheme}：站名使用版型文字色，找不到頁面沒有色帶且按鈕清楚`, async ({ page }) => {
    await preview(page, "NOTEBOOK");
    await gotoSettled(page, `/blog/${PREFIX}-missing`);
    await setScheme(page, scheme);
    for (const landmark of [page.getByRole("banner"), page.getByRole("contentinfo")]) {
      await expect.soft.poll(() => usesVar(landmark.locator("div.font-display"), "--color-primary")).toBe(true);
    }
    const notFound = page.locator("#main-content .min-h-screen");
    await expect.poll(() => style(notFound, "background-color")).toBe("rgba(0, 0, 0, 0)");
    await expect.poll(() => contrast(notFound.getByRole("link", { name: "返回首頁" }))).toBeGreaterThanOrEqual(4.5);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`筆記風${scheme}：案例列表的產業篩選、指標與內頁摘要看得清楚，320 起不水平捲動`, async ({ page }) => {
    await preview(page, "NOTEBOOK");
    await gotoSettled(page, `/cases?industry=${PREFIX}-industry`);
    await setScheme(page, scheme);
    const current = page.getByRole("navigation", { name: "依產業篩選" }).locator("a[aria-current]");
    await expect.poll(() => contrast(current)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => style(current, "text-decoration-line")).toBe("underline");
    const metric = page.getByRole("list", { name: "成果指標" }).locator("li span");
    for (const text of [metric.nth(0), metric.nth(1)]) await expect.poll(() => contrast(text)).toBeGreaterThanOrEqual(4.5);
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(overflow(page), `列表 ${width}px`).toBe(0);
    }
    await gotoSettled(page, `/cases/${PREFIX}-case`);
    const contact = page.getByRole("region", { name: "案例摘要" }).getByRole("link", { name: "合作聯絡" });
    await expect.poll(() => contrast(contact)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(overflow(page), "內頁 320px").toBe(0);
  });
}

const INNER = ["/cases", `/blog/${PREFIX}-work-1`, `/cases/${PREFIX}-case`,"/about", "/contact", "/collaboration", "/life", `/blog/${PREFIX}-life`];
const overflow = (page: Page) => () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("筆記風內頁套用紙張外框、卡片、按鈕與表單，窄螢幕沒有水平捲動", async ({ page }) => {
  test.setTimeout(90_000);
  await preview(page, "NOTEBOOK");
  for (const path of INNER) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoSettled(page, path);
    const main = page.locator("#main-content");
    expect(await style(main, "max-width"), path).toBe("1080px");
    expect(await style(main, "border-top-width"), path).toBe("1px");
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(overflow(page), `${path}（${width}px）`).toBe(0);
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of [`/blog/${PREFIX}-work-1`, `/cases/${PREFIX}-case`, "/about", "/collaboration"]) {
    await gotoSettled(page, path);
    expect(await style(page.locator("#main-content .wysiwyg"), "border-top-left-radius"), path).toBe("4px");
  }
  await gotoSettled(page, "/life");
  expect(await style(page.locator(`#main-content a[href="/blog/${PREFIX}-life"]`), "border-top-left-radius")).toBe("4px");
  await gotoSettled(page, "/search");
  expect(await style(page.locator("#main-content input[type=search], #main-content input[name=q]"), "border-top-left-radius")).toBe("3px");
  expect(await style(page.locator("#main-content button[type=submit]"), "border-top-left-radius")).toBe("2px");
});

for (const scheme of ["light", "dark"] as const) {
  test(`筆記風${scheme}：合作聯絡表單的欄位、按鈕與各種狀態`, { tag: DEV_SERVER }, async ({ page }) => {
    await preview(page, "NOTEBOOK");
    await gotoSettled(page, "/contact");
    await setScheme(page, scheme);
    const main = page.locator("#main-content");
    await expect(main.getByRole("heading", { level: 1, name: "合作聯絡" })).toBeVisible();

    for (const label of ["稱呼", "Email", "邀約類型", "內容"]) {
      const field = main.getByLabel(label, { exact: true });
      await expect(field).toBeEnabled();
      expect(await style(field, "border-top-left-radius"), label).toBe("3px");
      expect(await usesVar(field, "--color-card", "background-color"), label).toBe(true);
    }
    const consent = main.getByRole("checkbox", { name: /我同意/ });
    expect(await usesVar(consent, "--color-purple", "accent-color")).toBe(true);

    const submit = main.getByRole("button", { name: "送出" });
    expect(await style(submit, "border-top-left-radius")).toBe("2px");
    expect(await usesVar(submit, "--color-brand-bg", "background-color")).toBe(true);
    await expect.poll(() => contrast(submit)).toBeGreaterThanOrEqual(4.5);
    // 停用狀態：版型的按鈕顏色不蓋掉停用的淡化
    await submit.evaluate((button: HTMLButtonElement) => { button.disabled = true; });
    expect(await style(submit, "opacity")).toBe("0.6");
    await submit.evaluate((button: HTMLButtonElement) => { button.disabled = false; });

    await submit.click();
    const status = main.getByRole("status").filter({ hasText: "請確認" });
    await expect.poll(() => contrast(status)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => contrast(main.locator("form p[id$='-name-error']"))).toBeGreaterThanOrEqual(4.5);
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(overflow(page), `${width}px`).toBe(0);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    await main.getByLabel("稱呼").fill("版型測試");
    await main.getByLabel("Email").fill(`${PREFIX}-${scheme}@example.test`);
    await main.getByLabel("邀約類型").selectOption({ index: 1 });
    await main.getByLabel("內容").fill("想談合作");
    await consent.check();
    await page.getByTestId("recaptcha-stub-token-e2e-pass").first().click();
    await submit.click();
    const success = main.getByRole("status").filter({ hasText: "已收到" });
    await expect(page).toHaveURL(/\/contact\/thanks$/);
    await expect(success).toBeFocused();
    await expect.poll(() => contrast(success)).toBeGreaterThanOrEqual(4.5);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`筆記風${scheme}：頁尾不放訂閱表單，文章頁的表單顯示後台文案與確認信提示，並記下訂閱位置`, { tag: DEV_SERVER }, async ({ page }) => {
    const email = `${PREFIX}-news-${scheme}@example.test`;
    const original = await prisma.siteSetting.findUniqueOrThrow({
      where: { key: "default" },
      select: {
        showNewsletter: true, newsletterEmailEnabled: true,
        newsletterTitle: true, newsletterDesc: true, newsletterConfirmHint: true,
      },
    });
    await prisma.siteSetting.update({
      where: { key: "default" },
      data: {
        showNewsletter: true, newsletterEmailEnabled: true, newsletterTitle: "版型測試週報",
        newsletterDesc: "版型測試說明。", newsletterConfirmHint: "版型測試提示。",
      },
    });
    try {
      await preview(page, "NOTEBOOK");
      await gotoSettled(page, "/about");
      await expect(page.getByRole("contentinfo")).toBeVisible();
      await expect(page.getByRole("button", { name: "訂閱電子報" })).toHaveCount(0);

      await gotoSettled(page, `/blog/${PREFIX}-work-1`);
      await setScheme(page, scheme);
      // 文章頁的側欄與文末各有一份，依寬度只顯示其中一份
      const main = page.getByRole("main");
      const shown = { visible: true };
      const title = main.getByRole("heading", { name: "版型測試週報" }).filter(shown);
      const description = main.getByText("版型測試說明。").filter(shown);
      for (const text of [title, description]) {
        await expect(text).toBeVisible();
        await expect.poll(() => contrast(text)).toBeGreaterThanOrEqual(4.5);
      }
      await main.getByLabel("Email").filter(shown).fill(email);
      await main.getByTestId("recaptcha-stub-token-e2e-pass").filter(shown).click();
      await main.getByRole("button", { name: "訂閱電子報" }).filter(shown).click();
      const status = main.getByRole("status").filter({ hasText: "版型測試提示。", ...shown });
      await expect(status).toBeVisible();
      await expect.poll(() => contrast(status)).toBeGreaterThanOrEqual(4.5);
      const saved = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email } });
      expect(saved.subscribePlacement).toBe("ARTICLE");
    } finally {
      await prisma.newsletterSubscription.deleteMany({ where: { email } });
      await prisma.siteSetting.update({ where: { key: "default" }, data: original });
    }
  });
}

test("經典版的內頁不套用筆記風樣式", async ({ page }) => {
  await preview(page, "CLASSIC");
  await gotoSettled(page, "/about");
  const main = page.locator("#main-content");
  expect(await style(main, "max-width")).toBe("none");
  expect(await style(main, "border-top-width")).toBe("0px");
  expect(await style(main.locator(".wysiwyg"), "border-top-left-radius")).not.toBe("4px");
  await gotoSettled(page, "/blog?page=2");
  const current = page.getByRole("navigation", { name: "分頁導覽" }).locator('[aria-current="page"]');
  expect(await style(current, "text-decoration-line")).toBe("none");
});
