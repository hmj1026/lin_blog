import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { suggestV9Homepage, type Homepage } from "../../src/modules/site-appearance/client";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { pressWhenHydrated } from "./helpers/hydration";
import { discardHomepageDraft, latestHomepageRevision, publishPage, restorePublicHomepage, savePageDraft } from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

const PREVIEW = "/admin/preview/homepage?layout=V9";
const run = `v9-${randomUUID().slice(0, 8)}`;
const prisma = createPrismaClient(loadDatabaseUrl());
const posts: string[] = [];
let uploadId = "";

const mode = (page: Page, colorScheme: "light" | "dark") => page.emulateMedia({ colorScheme });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const solid = (color: string) => sharp({ create: { width: 1600, height: 920, channels: 3, background: color } }).png().toBuffer();

/** 三個版面位置都有圖片的 V9 首頁；圖片內容由 page.route 提供。 */
function homepage(images = true): Homepage {
  const src = images ? `/api/files/${uploadId}` : "";
  const suggested = suggestV9Homepage(structuredClone(DEFAULT_HOMEPAGE));
  const placement = { image: src, alt: "示意照片", focus: { x: 80, y: 30 } };
  return {
    ...suggested,
    sections: suggested.sections.map((section) => {
      if (section.key === "hero") return { ...section, enabled: true, title: `${run} 主標題`, image: src, imageAlt: "示意照片" };
      if (section.key === "featured") return { ...section, enabled: true, title: `${run} 精選`, postIds: posts };
      return section;
    }),
    placements: images ? { life: placement, cta: placement } : {},
  };
}

const leads = (page: Page) => page.getByRole("region", { name: `${run} 精選` }).getByRole("list").first().getByRole("heading").allTextContents();

/** 頁面是否載入 V9 的結構樣式與字型宣告。 */
const v9Assets = (page: Page) => page.evaluate(() => {
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText);
  return { styles: rules.some((rule) => rule.includes(".v9-hero")), fonts: rules.some((rule) => rule.startsWith("@font-face") && rule.includes("Noto Serif TC")) };
});

test.describe.configure({ mode: "serial" });

test("舊版型的頁面不載入 V9 的結構樣式與字型", async ({ page }) => {
  for (const path of ["/", "/blog"]) {
    await gotoSettled(page, path);
    await expect(page.locator("[data-site-layout='v9']")).toHaveCount(0);
    expect(await v9Assets(page), path).toEqual({ styles: false, fonts: false });
  }
});

test.beforeAll(async () => {
  const upload = await prisma.upload.create({
    data: { originalName: "a.png", storageKey: run, mimeType: "image/png", size: 1, visibility: "PUBLIC", width: 1600, height: 920 },
  });
  uploadId = upload.id;
  for (const name of ["甲", "乙", "丙"]) {
    const post = await prisma.post.create({
      data: {
        slug: `${run}-${name}`, title: `${run} ${name}`, excerpt: "摘要", content: "內文", status: "PUBLISHED",
        publishedAt: new Date("2020-01-01T00:00:00Z"),
      },
    });
    posts.push(post.id);
  }
});

test.afterAll(async () => {
  await prisma.post.deleteMany({ where: { id: { in: posts } } });
  await prisma.upload.deleteMany({ where: { id: uploadId } });
  await prisma.$disconnect();
});

test.describe("V9 首頁草稿", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await discardHomepageDraft(page);
    await savePageDraft(page, "homepage", homepage());
  });
  test.afterEach(async ({ page }) => discardHomepageDraft(page));

  test("四種寬度、淺色與深色都沒有水平捲動，可點範圍至少 44px", async ({ page }) => {
    const photo = await solid("#8a7a6a");
    await page.route(`**/api/files/${uploadId}*`, (route) => route.fulfill({ contentType: "image/png", body: photo }));
    await gotoSettled(page, PREVIEW);
    for (const scheme of ["light", "dark"] as const) {
      await mode(page, scheme);
      for (const width of [375, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => overflow(page), `${scheme} ${width}px`).toBe(0);
        const small = await page.locator("[data-site-layout='v9']").locator("a, button, input").evaluateAll((items) => items
          .filter((item) => {
            const { width: w, height: h } = item.getBoundingClientRect();
            return w > 1 && (w < 43.5 || h < 43.5);
          }).map((item) => item.textContent));
        expect(small, `${scheme} ${width}px`).toEqual([]);
      }
    }
  });

  test("主視覺與合作區塊壓在全白、全黑照片上仍看得清楚；手機照片在文字下方", async ({ page }) => {
    let photo = await solid("#ffffff");
    await page.route(`**/api/files/${uploadId}*`, (route) => route.fulfill({ contentType: "image/png", body: photo }));
    for (const color of ["#ffffff", "#000000"]) {
      photo = await solid(color);
      for (const scheme of ["light", "dark"] as const) {
        await mode(page, scheme);
        for (const width of [768, 1000, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await gotoSettled(page, PREVIEW);
          // 測試瀏覽器的捲軸不佔寬度；1000px 時補上 15px，重現內容比 100vw 窄的情況
          if (width === 1000) await page.evaluate(() => { document.body.style.marginRight = "15px"; });
          for (const selector of [".v9-hero", ".v9-cta"]) {
            const block = page.locator(selector);
            await block.scrollIntoViewIfNeeded();
            await expect.poll(() => block.locator(".v9-slot img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
            const copy = block.locator(".v9-copy");
            const text = await copy.evaluate((element) => {
              const [r, g, b] = getComputedStyle(element).color.match(/\d+/g)!.map(Number);
              return [r, g, b];
            });
            // 隱藏文字後擷取文字範圍，逐點比對實際畫出來的底色
            await copy.evaluate((element) => { [...element.children].forEach((child) => { (child as HTMLElement).style.visibility = "hidden"; }); });
            const { data, info } = await sharp(await copy.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
            const luminance = (rgb: number[]) => {
              const [r, g, b] = rgb.map((channel) => (channel / 255 <= 0.03928 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4));
              return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const ink = luminance(text);
            let lowest = 21;
            for (let index = 0; index < data.length; index += info.channels * 97) {
              const ground = luminance([data[index], data[index + 1], data[index + 2]]);
              lowest = Math.min(lowest, (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05));
            }
            expect(lowest, `${selector} 照片 ${color} ${scheme} ${width}px`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }

    await page.setViewportSize({ width: 375, height: 900 });
    const [copy, picture] = await page.locator(".v9-hero").evaluate((hero) => [".v9-copy", ".v9-slot"].map((name) => hero.querySelector(name)!.getBoundingClientRect().top));
    expect(copy).toBeLessThan(picture);
  });

  test("頁首與頁尾導覽的文字間距一致", async ({ page }) => {
    await savePageDraft(page, "homepage", { ...homepage(), showAbout: true });
    await gotoSettled(page, PREVIEW);
    for (const [width, header] of [[900, 20], [1280, 30]]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, expected] of [["主要導覽", header], ["頁尾導覽", 22]] as const) {
        const gaps = await page.getByRole("navigation", { name }).getByRole("link").evaluateAll((links) => {
          const boxes = links.map((link) => {
            const range = document.createRange();
            range.selectNodeContents(link);
            const { left, right, top } = range.getBoundingClientRect();
            return { left, right, top, filled: link.classList.contains("v9-pill") };
          });
          return boxes.slice(1).flatMap((box, index) => (box.top === boxes[index].top && !box.filled && !boxes[index].filled ? [box.left - boxes[index].right] : []));
        });
        expect(gaps.length, `${name} ${width}px`).toBeGreaterThan(0);
        for (const gap of gaps) expect(Math.abs(gap - expected), `${name} ${width}px：${gap}`).toBeLessThan(1);
      }
    }
  });

  test("圖片清空後改用沒有圖片的版面，不留空框", async ({ page }) => {
    await savePageDraft(page, "homepage", homepage(false));
    await gotoSettled(page, PREVIEW);
    await expect(page.getByRole("heading", { level: 1, name: `${run} 主標題` })).toBeVisible();
    await expect(page.locator(".v9-slot")).toHaveCount(0);
    await expect(page.locator(".v9-cta")).toBeVisible();
    expect(await overflow(page)).toBe(0);
  });

  test("精選文章改回草稿時補位，重新發布後回到原位", async ({ page }) => {
    const titles = ["甲", "乙", "丙"].map((name) => `${run} ${name}`);
    await gotoSettled(page, PREVIEW);
    expect(await leads(page)).toEqual(titles);

    await prisma.post.update({ where: { id: posts[1] }, data: { status: "DRAFT" } });
    await gotoSettled(page, PREVIEW);
    const filled = await leads(page);
    expect(filled).toHaveLength(3);
    expect([filled[0], filled[2]]).toEqual([titles[0], titles[2]]);
    expect(filled[1]).not.toBe(titles[1]);

    await prisma.post.update({ where: { id: posts[1] }, data: { status: "PUBLISHED" } });
    await gotoSettled(page, PREVIEW);
    expect(await leads(page)).toEqual(titles);
  });
});

test("公開後：手機選單可只用鍵盤操作，關閉 JavaScript 仍能前往各頁", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const since = await latestHomepageRevision(page);
  try {
    await publishPage(page, "homepage", homepage(false));

    const visitor = await browser.newContext({ viewport: { width: 375, height: 800 } });
    const reader = await visitor.newPage();
    await gotoSettled(reader, "/");
    const button = reader.getByRole("button", { name: "選單" });
    const menu = reader.getByRole("navigation", { name: "手機選單" });
    await pressWhenHydrated(button, "Enter");
    await expect(menu).toBeVisible();
    await reader.keyboard.press("Tab");
    await expect(menu.getByRole("link").first()).toBeFocused();
    await reader.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();

    await gotoSettled(reader, "/contact");
    await expect(reader.locator(".v9-cta")).toHaveCount(0);
    await visitor.close();

    const plain = await browser.newContext({ viewport: { width: 375, height: 800 }, javaScriptEnabled: false });
    const plainPage = await plain.newPage();
    await plainPage.goto("/");
    expect(await v9Assets(plainPage)).toEqual({ styles: true, fonts: true });
    await expect(plainPage.locator(".v9-header")).toHaveCSS("position", "sticky");
    await expect(plainPage.getByRole("button", { name: "選單" })).toBeHidden();
    const nav = plainPage.getByRole("navigation", { name: "主要導覽" });
    await expect(nav).toBeVisible();
    await nav.getByRole("link").first().click();
    await expect(plainPage).toHaveURL(/\/blog$/);
    await plain.close();
  } finally {
    await restorePublicHomepage(page, since);
  }
});
