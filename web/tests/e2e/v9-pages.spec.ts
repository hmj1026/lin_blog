import { randomUUID } from "node:crypto";
import { expect, test, type Locator } from "@playwright/test";
import sharp from "sharp";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { suggestV9Homepage } from "../../src/modules/site-appearance/client";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { pressWhenHydrated } from "./helpers/hydration";
import { discardHomepageDraft, latestHomepageRevision, publishPage, restorePublicHomepage, savePageDraft } from "./helpers/page-drafts";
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
    await savePageDraft(page, "homepage", { ...draft, placements: {} });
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
