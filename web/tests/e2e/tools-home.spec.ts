import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { suggestV9Homepage, type Homepage } from "../../src/modules/site-appearance/client";
import { SITE_LAYOUTS } from "../../src/modules/site-appearance/domain";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { pressWhenHydrated } from "./helpers/hydration";
import { discardHomepageDraft, latestHomepageRevision, publishDraft, publishPage,restorePublicHomepage, savePageDraft } from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

const run = `th-${randomUUID().slice(0, 8)}`;
const prisma = createPrismaClient(loadDatabaseUrl());
const NAMES = ["甲", "乙", "丙", "丁"].map((name) => `${run} 工具${name}`);
const tools: string[] = [];
/** 執行前就上架的工具；測試期間下架，結束時恢復。 */
let others: string[] = [];
let since = 0;

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  others = (await prisma.tool.findMany({ where: { published: true, deletedAt: null }, select: { id: true } })).map(({ id }) => id);
  await prisma.tool.updateMany({ where: { id: { in: others } }, data: { published: false } });
  for (const [index, name] of NAMES.entries()) {
    const tool = await prisma.tool.create({
      data: {
        slug: `${run}-${index}`, kind: "DOWNLOAD", published: true, publishedAt: new Date(Date.UTC(2026, 0, index + 1)),
        content: {
          name, summary: "整理行銷工作，找出下一步。", whenToUse: "規劃活動時使用。", next: { type: "none" },
          seoTitle: "", seoDescription: "", ogImage: "", text: "下載模板。", url: "https://example.com/template",
        },
      },
    });
    tools.push(tool.id);
  }
  const page = await browser.newPage();
  await loginAsAdmin(page);
  since = await latestHomepageRevision(page);
  await page.close();
});

test.afterAll(async ({ browser }) => {
  try {
    await prisma.tool.deleteMany({ where: { id: { in: tools } } });
    await prisma.tool.updateMany({ where: { id: { in: others } }, data: { published: true } });
    const page = await browser.newPage();
    await loginAsAdmin(page);
    await restorePublicHomepage(page, since);
    await page.close();
  } finally {
    await prisma.$disconnect();
  }
});

/** 開啟首頁工具區塊與導覽項目的首頁內容。 */
function homepage(layout: (typeof SITE_LAYOUTS)[number], toolIds: string[]): Homepage {
  const base = suggestV9Homepage(structuredClone(DEFAULT_HOMEPAGE));
  const arrangement = base.arrangements!.V9!;
  return {
    ...base,
    layout,
    arrangements: { V9: { ...arrangement, blocks: arrangement.blocks.map((block) => (block.key === "tools" ? { ...block, enabled: true } : block)) } },
    sectionExtras: {
      ...base.sectionExtras,
      tools: { eyebrow: "", title: "直接拿去用的工具", description: "不用登入，打開就能用。", links: [], toolIds },
    },
    navItems: base.navItems.map((item) => (item.key === "tools" ? { ...item, enabled: true } : item)),
  };
}

const block = (page: Page) => page.locator("[data-home-section='tools']");
const cardNames = (page: Page) => block(page).getByRole("heading", { level: 3 }).allTextContents();

test("挑選 3 個並發布後首頁依序顯示；下架一個後只剩 2 個", async ({ page }) => {
  await loginAsAdmin(page);
  const content = homepage("V9", [tools[2], tools[0], tools[1]]);
  await publishPage(page, "homepage", content);
  await gotoSettled(page, "/");
  expect(await cardNames(page)).toEqual([NAMES[2], NAMES[0], NAMES[1]]);
  await expect(block(page).getByRole("link", { name: /全部工具/ })).toHaveAttribute("href", "/tools");

  await prisma.tool.update({ where: { id: tools[0] }, data: { published: false } });
  try {
    // 工具由資料庫直接下架，重新發布首頁讓公開頁快取失效
    await publishPage(page, "homepage", content);
    await gotoSettled(page, "/");
    expect(await cardNames(page)).toEqual([NAMES[2], NAMES[1]]);

    // 後台標明已下架的挑選
    await gotoSettled(page, "/admin/appearance");
    await pressWhenHydrated(page.getByRole("button", { name: "編輯行銷工具箱" }), "Enter");
    const picker = page.getByRole("group", { name: /要列出的工具/ });
    await expect(picker.getByText(`${NAMES[0]}（已下架）`)).toBeVisible();
    await expect(picker.getByRole("checkbox", { name: NAMES[0] })).toHaveCount(0);
  } finally {
    await prisma.tool.update({ where: { id: tools[0] }, data: { published: true } });
  }
});

test("沒有挑選時顯示最新上架的 3 個", async ({ page }) => {
  await loginAsAdmin(page);
  await publishPage(page, "homepage", homepage("V9", []));
  await gotoSettled(page, "/");
  expect(await cardNames(page)).toEqual([NAMES[3], NAMES[2], NAMES[1]]);

  // 工具區塊只有 V9 首頁有
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  for (const width of [375, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await block(page).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
    const violations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (context: string) => Promise<{ violations: unknown[] }> } }).axe;
      return (await axe.run("[data-home-section='tools']")).violations;
    });
    expect(violations, `${width}px`).toEqual([]);
  }
});

test("沒有上架工具時，首頁區塊與選單都不出現", async ({ page }) => {
  await loginAsAdmin(page);
  await prisma.tool.updateMany({ where: { id: { in: tools } }, data: { published: false } });
  try {
    for (const layout of SITE_LAYOUTS) {
      await publishPage(page, "homepage", homepage(layout, []));
      await gotoSettled(page, "/");
      await expect(page.locator("header").first(), layout).toBeVisible();
      await expect(block(page), layout).toHaveCount(0);
      await expect(page.locator("a[href='/tools']"), layout).toHaveCount(0);
    }
  } finally {
    await prisma.tool.updateMany({ where: { id: { in: tools } }, data: { published: true } });
  }
});

for (const layout of SITE_LAYOUTS) {
  test(`${layout}：頁首與手機選單都能到工具箱`, async ({ page }) => {
    await loginAsAdmin(page);
    await publishPage(page, "homepage", homepage(layout, []));
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoSettled(page, "/");
    await page.locator("header").first().getByRole("link", { name: "工具箱", exact: true }).click();
    await expect(page).toHaveURL(/\/tools$/);
    await expect(page.getByRole("heading", { level: 1, name: "行銷工具箱" })).toBeVisible();

    // 經典版與 V9 的頁尾列出導覽；編輯風與筆記風的頁尾沒有導覽連結
    if (layout === "CLASSIC" || layout === "V9") {
      await expect(page.locator("footer").getByRole("link", { name: "工具箱", exact: true })).toHaveAttribute("href", "/tools");
    }

    await page.setViewportSize({ width: 375, height: 800 });
    await gotoSettled(page, "/");
    await pressWhenHydrated(page.locator("header").first().getByRole("button", { name: /選單/ }), "Enter");
    await page.locator("header").first().getByRole("link", { name: "工具箱", exact: true }).click();
    await expect(page).toHaveURL(/\/tools$/);
  });
}

test("缺少新欄位的舊設定仍可讀取、預覽與發布", async ({ page }) => {
  await loginAsAdmin(page);
  await discardHomepageDraft(page);
  const current = homepage("V9", []);
  const arrangement = current.arrangements!.V9!;
  const { tools: extra, ...extras } = current.sectionExtras!;
  // 舊版格式：導覽沒有工具箱、工具區塊沒有挑選欄位；版面排列原本就有工具區塊但一律關閉
  const old = {
    ...current,
    navItems: current.navItems.filter(({ key }) => key !== "tools"),
    arrangements: {
      V9: { ...arrangement, blocks: arrangement.blocks.map((item) => (item.key === "tools" ? { ...item, enabled: false } : item)) },
    },
    sectionExtras: { ...extras, tools: { eyebrow: extra!.eyebrow, title: extra!.title, description: extra!.description, links: extra!.links } },
  };
  // 儲存 API 要求每個導覽項目都在，舊格式只會是資料庫裡既有的資料：先建草稿再改寫
  await savePageDraft(page, "homepage", current);
  await prisma.pageDraft.update({ where: { page: "homepage" }, data: { content: old } });
  try {
    await gotoSettled(page, "/admin/appearance");
    await expect(page.getByLabel("/tools 導覽名稱")).toHaveValue("工具箱");
    await expect(page.getByLabel("顯示/tools")).not.toBeChecked();
    await gotoSettled(page, "/admin/preview/homepage?layout=V9");
    await expect(page.locator("header").first()).toBeVisible();
    await expect(block(page)).toHaveCount(0);

    await publishDraft(page, "homepage");
    await gotoSettled(page, "/");
    await expect(page.locator("header").first()).toBeVisible();
    await expect(block(page)).toHaveCount(0);
    await expect(page.locator("a[href='/tools']")).toHaveCount(0);
  } finally {
    await discardHomepageDraft(page);
  }
});
