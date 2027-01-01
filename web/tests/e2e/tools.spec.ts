import { expect, test } from "@playwright/test";
import { Prisma, type Tool } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { SITE_LAYOUTS } from "../../src/modules/site-appearance/domain";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { waitForHydrated } from "./helpers/hydration";
import { gotoSettled } from "./helpers/streaming";

test.describe.configure({ mode: "serial" });
const prisma = createPrismaClient(loadDatabaseUrl());
const prefix = `e2e-tools-${Date.now()}`;
const slug = (name: string) => `${prefix}-${name}`;
const base = (name: string) => ({ name, summary: "整理行銷工作，找出下一步。", whenToUse: "規劃行銷活動時使用。", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" });
const prompt = "請分析以下行銷目標。\n列出三個具體行動。\n最後說明衡量方式。";
const items = Array.from({ length: 8 }, (_, i) => ({ id: `item-${i}`, text: `${i < 4 ? "重要" : "一般"}項目${i + 1}`, important: i < 4 }));
const rows = [
  { name: "budget", kind: "CALCULATOR", calculatorKey: "ad-budget", content: { ...base("廣告預算試算"), defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 } } },
  { name: "performance", kind: "CALCULATOR", calculatorKey: "ad-performance", content: { ...base("廣告成效試算"), defaults: { adSpend: 30000, revenue: 120000, grossMarginRate: 45 } } },
  { name: "checklist", kind: "CHECKLIST", calculatorKey: null, content: { ...base("行銷準備清單"), items } },
  { name: "prompts", kind: "PROMPTS", calculatorKey: null, content: { ...base("行銷規劃指令"), prompts: [{ id: "prompt-1", title: "規劃活動", when: "開始規劃時", text: prompt }] } },
  { name: "article", kind: "ARTICLE", calculatorKey: null, content: { ...base("行銷入門指南"), html: "<p>從認識讀者開始規劃。</p>" } },
  { name: "download", kind: "DOWNLOAD", calculatorKey: null, content: { ...base("行銷計畫模板"), text: "下載模板。\n填入每月目標。", url: "https://example.com/template" } },
  { name: "hidden", kind: "DOWNLOAD", calculatorKey: null, content: { ...base("尚未上架的模板"), text: "尚未公開", url: "https://example.com/template" } },
];
const draftPostId = `${prefix}-draft-post`;
let saved: Tool[] = [];

test.beforeAll(async () => {
  await prisma.post.create({ data: { id: draftPostId, slug: slug("draft-post"), title: "尚未公開的下一步", excerpt: "摘要", content: "內文" } });
  saved = await prisma.tool.findMany({ where: { calculatorKey: { in: ["ad-budget", "ad-performance"] } } });
  for (const row of rows) {
    const data = { slug: slug(row.name), kind: row.kind, calculatorKey: row.calculatorKey, content: row.content as Prisma.InputJsonValue, published: row.name !== "hidden", publishedAt: new Date(), deletedAt: null };
    if (row.calculatorKey && saved.some((item) => item.calculatorKey === row.calculatorKey)) {
      await prisma.tool.update({ where: { calculatorKey: row.calculatorKey }, data });
    } else {
      await prisma.tool.create({ data });
    }
  }
  await prisma.tool.update({ where: { slug: slug("article") }, data: { content: { ...base("行銷入門指南"), next: { type: "post", postId: draftPostId }, html: '<p onclick="unsanitized()">從認識讀者開始規劃。</p>' } } });
  const target = await prisma.tool.findUniqueOrThrow({ where: { slug: slug("checklist") } });
  await prisma.toolSlugHistory.create({ data: { slug: slug("old"), toolId: target.id } });
});

test.afterAll(async () => {
  try {
    await prisma.toolSlugHistory.deleteMany({ where: { slug: slug("old") } });
    await prisma.tool.deleteMany({ where: { slug: { startsWith: prefix }, id: { notIn: saved.map((item) => item.id) } } });
    for (const row of saved) {
      await prisma.tool.update({ where: { id: row.id }, data: { ...row, content: row.content as Prisma.InputJsonValue } });
    }
    await prisma.post.deleteMany({ where: { id: draftPostId } });
  } finally {
    await prisma.$disconnect();
  }
});

test("試算、檢查清單與指令複製", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await gotoSettled(page, `/tools/${slug("budget")}`);
  await expect(page.getByText("32,000 元")).toBeVisible();
  const input = page.getByLabel("每月想成交幾筆（筆）");
  await waitForHydrated(input);
  await input.fill("0");
  await expect(page.getByText("32,000 元")).toHaveCount(0);
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("無法計算，請修正標示的欄位。")).toBeVisible();
  await input.fill("20");
  await page.getByLabel("每筆成交毛利（元，選填）").fill("-1");
  await expect(page.getByText("32,000 元", { exact: true })).toBeVisible();
  await expect(page.locator(".tool-verdict")).toHaveCount(0);
  await gotoSettled(page, `/tools/${slug("performance")}`);
  for (const value of ["24,000 元", "4.00", "2.22"]) {
    await expect(page.getByText(value, { exact: true })).toBeVisible();
  }
  await gotoSettled(page, `/tools/${slug("checklist")}`);
  const first = page.getByRole("checkbox", { name: "重要 重要項目1" });
  await waitForHydrated(first);
  await first.check();
  await page.getByRole("checkbox", { name: "重要 重要項目2" }).check();
  await expect(page.getByText("完成度 33%，尚餘 6 項")).toBeVisible();
  await expect(page.locator(".tool-reminders li")).toHaveText(["重要 重要項目3", "重要 重要項目4", "一般項目5", "一般項目6", "一般項目7", "一般項目8"]);
  await gotoSettled(page, `/tools/${slug("prompts")}`);
  const copy = page.getByRole("button", { name: "複製指令：規劃活動" });
  await waitForHydrated(copy);
  await copy.click();
  await expect(page.getByText("已複製指令。")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);
});

test("停用 JavaScript 仍輸出內容並停用互動", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(`/tools/${slug("budget")}`);
    await expect(page.getByText("32,000 元")).toBeVisible();
    await expect(page.getByLabel("每月想成交幾筆（筆）")).toBeDisabled();
    await expect(page.getByRole("button", { name: "恢復預設" })).toBeDisabled();
    await page.goto(`/tools/${slug("checklist")}`);
    await expect(page.getByRole("checkbox", { name: "重要 重要項目1" })).toBeVisible();
    await expect(page.getByRole("checkbox").first()).toBeDisabled();
    await page.goto(`/tools/${slug("prompts")}`);
    await expect(page.getByText(prompt)).toBeVisible();
    await expect(page.getByRole("button", { name: "複製指令：規劃活動" })).toBeDisabled();
  } finally {
    await context.close();
  }
});

test("未公開的下一步文章，其 id 不在頁面回應中", async ({ request }) => {
  const url = `/tools/${slug("article")}`;
  for (const headers of [{}, { RSC: "1" }] as Array<Record<string, string>>) {
    const body = await (await request.get(url, { headers })).text();
    expect(body).toContain("從認識讀者開始規劃。");
    expect(body).not.toContain(draftPostId);
    // 未清理的原始內文同樣只留在伺服器
    expect(body).not.toContain("unsanitized");
  }
});

test("沒有上架工具時列表回 404", async ({ request }) => {
  const published = await prisma.tool.findMany({ where: { published: true, deletedAt: null }, select: { id: true } });
  const ids = published.map((tool) => tool.id);
  await prisma.tool.updateMany({ where: { id: { in: ids } }, data: { published: false } });
  try {
    expect((await request.get("/tools")).status()).toBe(404);
  } finally {
    await prisma.tool.updateMany({ where: { id: { in: ids } }, data: { published: true } });
  }
  expect((await request.get("/tools")).status()).toBe(200);
});

test("公開狀態、舊網址與網站地圖", async ({ request }) => {
  expect((await request.get(`/tools/${slug("hidden")}`)).status()).toBe(404);
  expect((await request.get(`/tools/${slug("missing")}`)).status()).toBe(404);
  const redirect = await request.get(`/tools/${slug("old")}`, { maxRedirects: 0 });
  expect(redirect.status()).toBe(301);
  expect(redirect.headers().location).toContain(`/tools/${slug("checklist")}`);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/tools<");
  expect(sitemap).toContain(`/tools/${slug("checklist")}<`);
  expect(sitemap).not.toContain(`/tools/${slug("hidden")}<`);
});

for (const layout of SITE_LAYOUTS) {
  test(`${layout} 各寬度與深色模式`, async ({ page }) => {
    test.setTimeout(180_000);
    await loginAsAdmin(page);
    expect((await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 })).status()).toBe(303);
    const pages = layout === "V9" ? ["list", "budget", "performance", "checklist", "prompts", "article", "download"] : ["list", "budget", "checklist", "prompts"];
    for (const name of pages) {
      for (const [width, colorScheme] of [[375, "light"], [1280, "light"], [1280, "dark"]] as const) {
        await page.setViewportSize({ width, height: 900 });
        // 關掉動態效果，axe 不會量到滑過或轉場中的顏色
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await gotoSettled(page, name === "list" ? "/tools" : `/tools/${slug(name)}`);
        if (name === "list") {
          expect(await page.locator(".tool-card").count()).toBeGreaterThanOrEqual(3);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
        const violations = await page.evaluate(async () => {
          const axe = (window as unknown as { axe: { run: () => Promise<{ violations: unknown[] }> } }).axe;
          return (await axe.run()).violations;
        });
        expect(violations).toEqual([]);
      }
    }
  });
}
