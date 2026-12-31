import { randomUUID } from "node:crypto";
import { expect, test, type Locator } from "@playwright/test";
import { Prisma } from "@prisma/client";
import sharp from "sharp";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { suggestV9Homepage } from "../../src/modules/site-appearance/client";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { focusWhenHydrated, pressWhenHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import {
  discardHomepageDraft, latestHomepageRevision, publishPage, readCollaboration, restorePublicHomepage, savePageDraft,
} from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

const prisma = createPrismaClient(loadDatabaseUrl());
const run = `v9-pages-${randomUUID().slice(0, 8)}`;
const views = ["blog", "cases", "contact"];
const homepage = suggestV9Homepage(structuredClone(DEFAULT_HOMEPAGE));
const settings = "/api/admin/inquiries/settings";
const tag = `標籤${run}`;
const category = `分類${run}`;
let uploadId: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const upload = await prisma.upload.create({
    data: { originalName: "header.png", storageKey: run, mimeType: "image/png", size: 1, visibility: "PUBLIC", width: 1600, height: 920 },
  });
  uploadId = upload.id;
  await prisma.category.create({ data: { slug: run, name: category, purpose: "PROFESSIONAL" } });
  await prisma.tag.create({ data: { slug: run, name: tag } });
  await prisma.post.create({ data: {
    title: run, slug: run, excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: new Date("2020-01-01"),
    categories: { connect: { slug: run } }, tags: { connect: { slug: run } }, coverImage: `/api/files/${uploadId}`,
  } });
});

test.afterAll(async () => {
  await prisma.postViewEvent.deleteMany({ where: { post: { slug: run } } });
  await prisma.post.deleteMany({ where: { slug: run } });
  await prisma.tag.deleteMany({ where: { slug: run } });
  await prisma.category.deleteMany({ where: { slug: run } });
  await prisma.upload.deleteMany({ where: { id: uploadId } });
  await prisma.$disconnect();
});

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

test("草稿與公開頁的圖片、窄螢幕排列、搜尋、鍵盤與無腳本閱讀", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  const since = await latestHomepageRevision(page);
  const original = (await (await page.request.get("/api/site-settings")).json()).data;
  const setContact = async (showContact: boolean, showContactForm: boolean) => {
    const response = await page.request.put(settings, { headers: SAME_ORIGIN, data: { showContact, showContactForm } });
    expect(response.ok()).toBeTruthy();
  };
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const reader = await context.newPage();
  const noScript = await plain.newPage();
  const image = { image: `/api/files/${uploadId}`, alt: "頁首照片", focus: { x: 70, y: 30 } };
  const draft = { ...homepage, showCases: true, placements: Object.fromEntries(views.map(view => [`${view}-header`, image])) };
  const body = await sharp({ create: { width: 1600, height: 920, channels: 3, background: "#ffffff" } }).png().toBuffer();
  for (const target of [reader, page, noScript]) {
    await target.route(`**/api/files/${uploadId}*`, route => route.fulfill({ body, contentType: "image/png" }));
  }
  try {
    await setContact(true, true);
    await discardHomepageDraft(page);
    await savePageDraft(page, "homepage", draft);
    for (const view of views) {
      await gotoSettled(page, `/admin/preview/homepage?layout=V9&view=${view}`);
      await expect(page.locator(`[data-placement="${view}-header"] img`)).toHaveAttribute("alt", image.alt);
    }
    await publishPage(page, "homepage", draft);
    // 清空是保留位置、把圖片設為空字串；缺少的位置代表沿用公開值
    const cleared = Object.fromEntries(Object.keys(draft.placements).map((key) => [key, { ...image, image: "", alt: "" }]));
    await savePageDraft(page, "homepage", { ...draft, placements: cleared });
    for (const view of views) {
      await gotoSettled(page, `/admin/preview/homepage?layout=V9&view=${view}`);
      await expect(page.locator(".v9-page-head h1")).toBeVisible();
      await expect(page.locator(".v9-page-head .v9-slot")).toHaveCount(0);
    }

    const paths = [`/blog?category=${run}`, `/category/${run}`, `/tag/${run}`, "/life", `/search?q=${encodeURIComponent(tag)}`, "/cases", "/contact"];
    for (const path of paths) {
      await gotoSettled(reader, path);
      const head = reader.locator(".v9-page-head");
      await expect(head.locator("h1")).toBeVisible();
      const view = path.slice(1).split("?")[0];
      if (views.includes(view)) await expect(head.locator(`[data-placement="${view}-header"] img`)).toBeVisible();
      for (const colorScheme of ["light", "dark"] as const) {
        await reader.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        for (const width of [375, 768, 1024, 1280]) {
          await reader.setViewportSize({ width, height: 900 });
          await expect.poll(() => reader.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
            `${path} ${colorScheme} ${width}px`).toBe(0);
          if (views.includes(view)) {
            const stacked = await head.evaluate(el => el.querySelector(".v9-slot")!.getBoundingClientRect().bottom <= el.querySelector("h1")!.getBoundingClientRect().top);
            expect(stacked).toBe(width <= 640);
          }
          if (view === "blog") {
            // 欄位標籤只給螢幕閱讀器；寬畫面搜尋與分類同一列
            await expect(reader.getByLabel("搜尋關鍵字")).toBeVisible();
            await expect(reader.locator("label[for='search-page-q']")).toHaveCSS("position", "absolute");
            if (width === 1280) {
              const { field, chips } = await readBoxes({ field: reader.locator("#search-page-q"), chips: reader.locator(".v9-filters") });
              expect(field.x + field.width).toBeLessThan(chips.x);
              expect(field.y).toBeLessThan(chips.y + chips.height);
              expect(chips.y).toBeLessThan(field.y + field.height);
            }
            const grid = reader.locator(".v9-grid");
            expect(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(width <= 640 ? 1 : 3);
            const cover = grid.locator(".v9-cover");
            await expect(cover.locator("img")).toHaveCSS("object-fit", "contain");
            expect(await cover.evaluate(el => el.clientWidth === el.clientHeight)).toBe(true);
          }
          if (view === "contact") {
            await expect(reader.locator(".v9-cta")).toHaveCount(0);
            await expect(reader.getByLabel("稱呼")).toHaveCSS("font-size", "16px");
            const form = reader.locator(".v9-contact form");
            expect(await form.locator(".grid").first().evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(width <= 640 ? 1 : 2);
          }
        }
        const ink = view === "contact" ? reader.locator(".v9-contact button[type=submit]")
          : view === "blog" ? reader.locator(".v9-filters [aria-current]") : reader.locator("main");
        await expect.poll(() => contrast(ink)).toBeGreaterThanOrEqual(4.5);
      }
      const response = await noScript.goto(path);
      await expect(noScript.locator("main h1")).toBeVisible();
      if (view === "contact") {
        expect(response?.headers()["cache-control"]).toContain("no-store");
        expect(await reader.evaluate(() => Boolean(window.__linBlogTracking))).toBe(false);
      }
      if (["blog", "category", "tag", "search"].includes(view)) await expect(noScript.locator(".v9-grid")).toContainText(run);
    }

    await gotoSettled(reader, "/blog");
    const search = reader.getByRole("searchbox");
    await search.fill(category);
    await pressWhenHydrated(search, "Enter");
    await expect(reader).toHaveURL(/\/search\?q=/);
    await expect(reader.locator(".v9-grid")).toContainText(run);
  } finally {
    await context.close();
    await plain.close();
    await restorePublicHomepage(page, since);
    await setContact(original.showContact, original.showContactForm);
  }
});

const TRANSPARENT = "rgba(0, 0, 0, 0)";
const fullBleed = (locator: Locator) => locator.evaluate((element) => (
  Math.abs(element.getBoundingClientRect().width - document.documentElement.clientWidth) < 1
));
const columns = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);

test("文章、案例、服務、關於我、合作邀約與其他頁面在各寬度與深淺色下可讀", async ({ page, browser }) => {
  test.setTimeout(420_000);
  await loginAsAdmin(page);
  const since = await latestHomepageRevision(page);
  const collaboration = await readCollaboration();
  const site = await prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" } });
  const about = {
    aboutTitle: site.aboutTitle, aboutContent: site.aboutContent, aboutAllowRawHtml: site.aboutAllowRawHtml,
    aboutShowRawHtmlToc: site.aboutShowRawHtmlToc, aboutHideTitle: site.aboutHideTitle,
    aboutExcerpt: site.aboutExcerpt, aboutPortrait: site.aboutPortrait, aboutPortraitAlt: site.aboutPortraitAlt,
  };
  const servicesRow = await prisma.sitePage.findUnique({ where: { key: "services" } });
  const src = `/api/files/${uploadId}`;
  const sections = "<p>開場說明。</p><h2>第一段</h2><p>第一段內容。</p><h2>第二段</h2><ul><li>甲</li><li>乙</li></ul>";
  const caseSlug = `${run}-case`;
  await prisma.industry.create({ data: { slug: run, name: `產業${run}` } });
  const featured = await prisma.post.create({ data: {
    type: "CASE", slug: caseSlug, title: "讓衛教文章被搜尋看見", excerpt: "更新官網文章，讓有需求的人更容易找到診所。",
    status: "PUBLISHED", publishedAt: new Date("2020-01-01"), casePeriod: "近三個月",
    // 一般模式的內文不保留 figure，圖表就是一張圖片；圖說寫在 title
    content: `<p><img src="${src}" alt="曝光趨勢圖" title="近三個月自然搜尋曝光"></p>${sections}`,
    metrics: ["18.7 萬", "4.41 萬", "9 篇"].map((value, index) => (
      { name: `指標${index + 1}`, value, period: "", basis: "", sourceNote: "", public: true })),
    industry: { connect: { slug: run } },
  } });
  for (const index of [1, 2, 3, 4]) {
    await prisma.post.create({ data: {
      slug: `${run}-next-${index}`, title: `同分類文章 ${index}`, excerpt: "摘要", content: "內文", status: "PUBLISHED",
      publishedAt: new Date(`2020-02-0${index}`), categories: { connect: { slug: run } },
    } });
  }
  await prisma.post.update({ where: { slug: run }, data: { content: sections } });

  const serviceIds = [`${run}-a`, `${run}-b`];
  const services = {
    title: "從行銷策略出發，找到適合品牌的成長方法", intro: "先把問題釐清，再決定做什麼。", caseId: featured.id,
    seoTitle: "", seoDescription: "", ogImage: "", published: true,
    services: serviceIds.map((id, index) => (
      { id, name: `服務 ${index + 1}`, summary: "讓客人搜尋問題時能看到你。", items: ["關鍵字與內容布局", "網站架構建議"], enabled: true })),
    concerns: [{ text: "網站有流量，卻沒有人詢問", serviceId: serviceIds[1] }],
    steps: [{ title: "了解需求", description: "說明目標" }, { title: "提出方案", description: "" }],
  };
  const image = { image: src, alt: "示意照片", focus: { x: 70, y: 30 } };
  const published = {
    ...homepage, showCases: true, showAbout: true,
    sections: homepage.sections.map((section) => (section.key === "cases" ? { ...section, caseId: featured.id } : section)),
    placements: { "services-header": image, [`service:${serviceIds[0]}`]: image, [`service:${serviceIds[1]}`]: image },
  };
  const gradient = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="920"><defs><linearGradient id="g"><stop offset="0" stop-color="#e8ded0"/><stop offset="1" stop-color="#6b7560"/></linearGradient></defs><rect width="1600" height="920" fill="url(#g)"/></svg>');
  const body = await sharp(gradient).png().toBuffer();
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const reader = await context.newPage();
  const noScript = await plain.newPage();
  for (const target of [reader, page, noScript]) {
    await target.route(`**/*${uploadId}*`, (route) => route.fulfill({ body, contentType: "image/png" }));
  }
  try {
    await publishPage(page, "homepage", published);
    await publishPage(page, "services", services);
    await publishPage(page, "about", {
      aboutTitle: "關於我", aboutContent: sections, aboutAllowRawHtml: false, aboutShowRawHtmlToc: false, aboutHideTitle: false,
      aboutExcerpt: "十年以上行銷實務經驗。", aboutPortrait: src, aboutPortraitAlt: "人像",
    });
    await publishPage(page, "collaboration", {
      title: "合作邀約", content: sections, allowRawHtml: false, showRawHtmlToc: false, seoTitle: "", seoDescription: "", published: true,
    });

    const pages = {
      post: `/blog/${run}`, case: `/cases/${caseSlug}`, services: "/services", about: "/about",
      collaboration: "/collaboration", privacy: "/privacy", thanks: "/contact/thanks", newsletter: "/newsletter/manage",
    };
    for (const [name, path] of Object.entries(pages)) {
      await gotoSettled(reader, path);
      await expect(reader.locator("[data-site-layout='v9']")).not.toHaveCount(0);
      for (const colorScheme of ["light", "dark"] as const) {
        await reader.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        for (const width of [375, 768, 1024, 1280]) {
          const at = `${path} ${colorScheme} ${width}px`;
          await reader.setViewportSize({ width, height: 900 });
          await expect.poll(() => reader.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), at).toBe(0);
          if (name === "post") {
            expect(await columns(reader.locator(".v9-post-head")), at).toBe(width <= 640 ? 1 : 2);
            const { cover } = await readBoxes({ cover: reader.locator(".v9-post-head .v9-cover") });
            expect(Math.abs(cover.width - cover.height), at).toBeLessThan(1);
            await expect(reader.locator(".v9-next li")).toHaveCount(3);
            // 「接著看」是整寬色帶：桌機日期在左、標題在右，手機上下
            expect(await fullBleed(reader.locator(".v9-next")), at).toBe(true);
            const row = reader.locator(".v9-next li").first();
            const { date, name: title } = await readBoxes({ date: row.locator("span"), name: row.locator("b") });
            if (width <= 640) expect(date.y + date.height, at).toBeLessThanOrEqual(title.y + 1);
            else expect(date.x + date.width, at).toBeLessThanOrEqual(title.x);
            // 目錄用 V9 配色，每個連結至少可點 44px
            const toc = reader.getByRole("navigation", { name: "目錄" });
            const { link } = await readBoxes({ link: toc.getByRole("link").first() });
            expect(link.height, at).toBeGreaterThanOrEqual(44);
            await expect(toc.locator("li > span").first()).toHaveCSS("color", colorScheme === "light" ? "rgb(79, 89, 69)" : "rgb(185, 198, 170)");
            if (colorScheme === "dark") {
              // 卡片用 V9 深色卡片色，不用偏咖啡色的底
              for (const card of [toc, reader.getByRole("button", { name: "分享到 LINE" })]) {
                await expect(card).toHaveCSS("background-color", "rgb(36, 40, 34)");
              }
            }
          }
          if (name === "case" || name === "about") {
            const { lead } = await readBoxes({ lead: reader.locator(".v9-sections > .wysiwyg") });
            expect(lead.width, at).toBeLessThanOrEqual(720);
          }
          if (name === "case") expect(await columns(reader.locator(".v9-cs").first()), at).toBe(width <= 640 ? 1 : 2);
          if (name === "services") {
            const [first, second] = [reader.locator(".v9-svc").nth(0), reader.locator(".v9-svc").nth(1)];
            const boxes = await readBoxes({
              picture: first.locator(".v9-slot"), text: first.locator("h3"),
              nextPicture: second.locator(".v9-slot"), nextText: second.locator("h3"),
            });
            if (width <= 640) expect(boxes.picture.y + boxes.picture.height, at).toBeLessThanOrEqual(boxes.text.y);
            else {
              // 第一項一律圖左文右；第二項超過 860px 換成圖右
              expect(boxes.picture.x, at).toBeLessThan(boxes.text.x);
              expect(boxes.nextPicture.x < boxes.nextText.x, at).toBe(width <= 860);
            }
          }
        }
        await expect.poll(() => contrast(reader.locator("main h1")), `${path} ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
        if (name === "case") {
          const figure = reader.locator(".v9-case-figure img");
          await expect(figure).toHaveCSS("border-radius", "0px");
          await expect(figure).toHaveCSS("box-shadow", "none");
          await expect(figure).not.toHaveAttribute("title");
          await expect(reader.locator(".v9-case-figure figcaption")).toHaveText("近三個月自然搜尋曝光");
          // 期間相同時只在文末列一次；數字區不撐滿版心
          await expect(reader.locator(".v9-case-nums small")).toHaveCount(0);
          await expect.poll(() => reader.locator(".v9-case-nums").evaluate((element) => (
            element.lastElementChild!.getBoundingClientRect().right - element.firstElementChild!.getBoundingClientRect().left
          ))).toBeLessThanOrEqual(900);
          await expect.poll(() => contrast(reader.locator(".v9-case-end p"))).toBeGreaterThanOrEqual(4.5);
        }
        if (name === "case" || name === "about") {
          await expect(reader.getByRole("navigation", { name: "目錄" })).toHaveCount(0);
          const item = reader.locator(".v9-cs li").first();
          await expect(item).toHaveCSS("list-style-type", "none");
          await expect(reader.locator(".v9-cs li").nth(1)).toHaveCSS("border-top-width", "1px");
        }
        if (name === "about") {
          await expect(reader.getByRole("heading", { name: "代表案例" })).toBeVisible();
          await expect(reader.getByRole("link", { name: "所有案例 →" })).toBeVisible();
          expect(await fullBleed(reader.locator("section[aria-labelledby='about-case']"))).toBe(true);
          await expect(reader.locator("section[aria-labelledby='about-case']")).not.toHaveCSS("background-color", TRANSPARENT);
        }
        if (name === "services") {
          for (const band of ["services-concerns", "services-steps"]) {
            const section = reader.locator(`section[aria-labelledby='${band}']`);
            expect(await fullBleed(section), band).toBe(true);
            await expect(section).not.toHaveCSS("background-color", TRANSPARENT);
          }
          await expect(reader.locator(".v9-concerns a").first()).not.toHaveCSS("box-shadow", "none");
          const concernCard = reader.locator(".v9-concerns a").first();
          await expect(concernCard.locator("span")).toHaveCSS("font-family", /Noto Serif TC/);
          await expect(concernCard.locator("span")).toHaveCSS("font-size", "20px");
          await expect(concernCard.locator("small")).toHaveCSS("text-decoration-line", "none");
          await focusWhenHydrated(concernCard);
          await expect(concernCard.locator("small")).toHaveCSS("text-decoration-line", "underline");
          await concernCard.blur();
          await expect(reader.locator(".v9-svc").nth(1)).toHaveCSS("border-top-width", "0px");
          await expect(reader.locator(".v9-steps strong").first()).toHaveCSS("display", "block");
        }
        if (name === "post") {
          // 沒有合作區塊圖片時，深綠區與頁尾之間仍看得出分界
          await expect(reader.locator(".v9-footer")).toHaveCSS("border-top-width", "1px");
        }
      }
      if (["post", "case", "services", "about", "collaboration"].includes(name)) {
        await noScript.goto(path);
        await expect(noScript.locator("main h1")).toBeVisible();
        await expect(noScript.locator("main")).toContainText(name === "services" ? "了解需求" : "第一段內容。");
      }
    }

    // 前台路由找不到內容時仍在版型外框內；完全不存在的網址只有根層 404（四個版型相同）
    for (const [path, framed] of [[`/blog/${run}-missing`, 1], [`/${run}-missing`, 0]] as const) {
      const response = await reader.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(reader.locator("[data-site-layout='v9']"), path).toHaveCount(framed);
      await expect(reader.locator(".v9-footer"), path).toHaveCount(framed);
      for (const colorScheme of ["light", "dark"] as const) {
        await reader.emulateMedia({ colorScheme });
        for (const text of [reader.getByRole("heading", { name: "找不到頁面" }), reader.getByText("你要找的內容不存在"), reader.getByRole("link", { name: "返回首頁" })]) {
          await expect.poll(() => contrast(text), `${path} ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }

    await gotoSettled(reader, "/services");
    const concern = reader.getByRole("link", { name: /網站有流量/ });
    await pressWhenHydrated(concern, "Enter");
    await expect(reader).toHaveURL(new RegExp(`#service-${serviceIds[1]}$`));

    const cleared = Object.fromEntries(Object.keys(published.placements).map((key) => [key, { ...image, image: "", alt: "" }]));
    await publishPage(page, "homepage", { ...published, placements: cleared });
    await gotoSettled(reader, "/services");
    await expect(reader.locator("main .v9-slot")).toHaveCount(0);
    await expect(reader.locator(".v9-svc h3")).toHaveCount(2);
  } finally {
    await context.close();
    await plain.close();
    await restorePublicHomepage(page, since);
    await publishPage(page, "services", { ...services, published: false });
    await publishPage(page, "about", about);
    await publishPage(page, "collaboration", collaboration);
    await prisma.pageDraft.deleteMany({ where: { page: "services" } });
    await prisma.contentRevision.deleteMany({ where: { resourceType: "services" } });
    await prisma.sitePage.deleteMany({ where: { key: "services" } });
    if (servicesRow) await prisma.sitePage.create({ data: { ...servicesRow, data: servicesRow.data ?? Prisma.DbNull } });
    await prisma.postViewEvent.deleteMany({ where: { post: { slug: { startsWith: `${run}-` } } } });
    await prisma.post.deleteMany({ where: { slug: { startsWith: `${run}-` } } });
    await prisma.industry.deleteMany({ where: { slug: run } });
  }
});
