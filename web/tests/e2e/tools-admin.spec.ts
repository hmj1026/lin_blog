import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { Prisma } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { login, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { waitForHydrated } from "./helpers/hydration";
import { gotoSettled } from "./helpers/streaming";

const prisma = createPrismaClient(loadDatabaseUrl());
const prefix = `e2e-tool-${Date.now()}`;

test.afterAll(async () => {
  await prisma.tool.deleteMany({ where: { slug: { startsWith: prefix } } });
  await prisma.$disconnect();
});

const common = (name: string) => ({
  name, summary: "投放廣告前先確認準備是否完整", whenToUse: "開始花錢買流量之前", next: { type: "none" },
  seoTitle: "", seoDescription: "", ogImage: "",
});
const contents = {
  CHECKLIST: {
    items: [
      { id: "a", text: "確認轉換目標與追蹤事件都已設定完成", important: true },
      { id: "b", text: "準備三組素材", important: false },
    ],
  },
  PROMPTS: {
    prompts: [{ id: "p", title: "整理顧客疑問", when: "寫文案之前", text: "請列出顧客常見的疑問。\n依購買階段分類。" }],
  },
  ARTICLE: { html: "<h2>開始之前</h2><p>先寫下這次想達成的目標，再決定預算。</p>" },
  DOWNLOAD: { text: "每週檢視廣告成效用的試算表。", url: "https://example.com/templates/weekly-ads-report-template.xlsx" },
};
type Kind = keyof typeof contents;

function createTool(kind: Kind, suffix: string, { published = false, ...content }: Record<string, unknown> = {}) {
  return prisma.tool.create({
    data: {
      slug: `${prefix}-${suffix}`, kind, published: published as boolean, publishedAt: published ? new Date() : null,
      content: { ...common(`測試工具 ${suffix}`), ...contents[kind], ...content } as Prisma.InputJsonValue,
    },
  });
}
const readTool = (id: string) => prisma.tool.findUniqueOrThrow({ where: { id }, include: { draft: true } });
const nameOf = (value: unknown) => (value as { name: string }).name;

async function openEditor(page: Page, id: string) {
  await gotoSettled(page, `/admin/tools/${id}`);
  await waitForHydrated(page.getByLabel("名稱", { exact: true }));
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("新增一份檢查清單到上架", async ({ page }) => {
  test.setTimeout(90_000);
  await gotoSettled(page, "/admin/tools");
  await waitForHydrated(button(page, "新增工具"));
  await button(page, "新增工具").click();
  await button(page, "檢查清單").click();
  await page.getByLabel("名稱", { exact: true }).fill("上架前檢查");
  await page.getByLabel("英文代稱").fill(`${prefix}-new`);
  await button(page, "建立工具").click();
  await expect(page).toHaveURL(/\/admin\/tools\/[a-z0-9]+$/);

  await waitForHydrated(page.getByLabel("名稱", { exact: true }));
  await expect(page.getByText("尚未上架", { exact: true })).toBeVisible();
  await page.getByLabel("解決什麼問題").fill("避免漏掉上架前的設定");
  await button(page, "新增項目").click();
  await expect(page.getByLabel("第 1 項", { exact: true })).toBeFocused();
  await page.getByLabel("第 1 項", { exact: true }).fill("確認追蹤碼");
  const row = () => prisma.tool.findUniqueOrThrow({ where: { slug: `${prefix}-new` }, include: { draft: true } });
  await expect.poll(async () => JSON.stringify((await row()).draft?.content)).toContain("確認追蹤碼");
  await expect(page.getByText("草稿已儲存")).toBeVisible();
  expect((await row()).published).toBe(false);

  await button(page, "上架").click();
  await expect(button(page, "下架")).toBeVisible();
  const stored = await row();
  expect(stored.published).toBe(true);
  expect(stored.draft).toBeNull();

  // 上架後前台可以直接使用
  await gotoSettled(page, `/tools/${prefix}-new`);
  await expect(page.getByRole("heading", { level: 1, name: "上架前檢查" })).toBeVisible();
  const item = page.getByRole("checkbox", { name: "確認追蹤碼" });
  await waitForHydrated(item);
  await item.check();
  await expect(page.getByText("完成度 100%，全部檢查完了")).toBeAttached();
});

test("修改已上架的工具，發布前公開內容不變", async ({ page, context }) => {
  const { id } = await createTool("CHECKLIST", "live", { published: true });
  await openEditor(page, id);
  await page.getByLabel("名稱", { exact: true }).fill("尚未公開的新名稱");
  // 自動儲存還沒送出就按預覽
  const popup = context.waitForEvent("page");
  await button(page, "預覽").click();
  await expect((await popup).getByRole("heading", { level: 1, name: "尚未公開的新名稱" })).toBeVisible();
  await expect(page.getByText("草稿已儲存")).toBeVisible();
  let stored = await readTool(id);
  expect(nameOf(stored.content)).toBe("測試工具 live");
  expect(JSON.stringify(stored.draft?.content)).toContain("尚未公開的新名稱");

  await button(page, "發布更新").click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible();
  stored = await readTool(id);
  expect(nameOf(stored.content)).toBe("尚未公開的新名稱");
  expect(stored.draft).toBeNull();

  await button(page, "下架").click();
  await expect(page.getByText("工具已下架，訪客看不到了。")).toBeVisible();
  expect((await readTool(id)).published).toBe(false);

  // 下架後不必重新載入即可繼續編輯，改代稱再上架
  await page.getByLabel("代稱").fill(`${prefix}-renamed`);
  await expect(page.getByText("草稿已儲存")).toBeVisible();
  await button(page, "上架").click();
  await expect(button(page, "下架")).toBeVisible();
  expect((await readTool(id)).slug).toBe(`${prefix}-renamed`);
  const redirect = await page.request.get(`/tools/${prefix}-live`, { maxRedirects: 0 });
  expect(redirect.status()).toBe(301);
  expect(redirect.headers().location).toContain(`/tools/${prefix}-renamed`);
});

test("草稿格式損壞時可在編輯頁捨棄", async ({ page }) => {
  const { id } = await createTool("CHECKLIST", "broken");
  await prisma.toolDraft.create({ data: { toolId: id, baseRevision: 0, content: { slug: "x" } } });
  await gotoSettled(page, `/admin/tools/${id}`);
  await waitForHydrated(button(page, "捨棄草稿"));
  await button(page, "捨棄草稿").click();
  await button(page, "確認捨棄").click();
  await expect(page.getByLabel("名稱", { exact: true })).toHaveValue("測試工具 broken");
  expect((await readTool(id)).draft).toBeNull();
});

test("別的分頁下架後，舊分頁按發布更新不會重新上架", async ({ page, context }) => {
  const { id } = await createTool("CHECKLIST", "stale", { published: true });
  await openEditor(page, id);
  await page.getByLabel("名稱", { exact: true }).fill("舊分頁的修改");
  await expect(page.getByText("草稿已儲存")).toBeVisible();
  const other = await context.newPage();
  await openEditor(other, id);
  await button(other, "下架").click();
  await expect(other.getByText("工具已下架，訪客看不到了。")).toBeVisible();

  await button(page, "發布更新").click();
  await expect(page.getByText(/工具已被下架，這次沒有發布/)).toBeVisible();
  await expect(button(page, "下架")).toHaveCount(0);
  await expect(button(page, "上架")).toBeVisible();
  expect((await readTool(id)).published).toBe(false);
});

test("上架被擋時列出全部問題、標出欄位並移到第一欄", async ({ page }) => {
  const { id } = await createTool("CHECKLIST", "blocked", {
    summary: "", items: [{ id: "a", text: "完整的項目", important: false }, { id: "b", text: "【待補】", important: false }],
  });
  await openEditor(page, id);
  await button(page, "上架").click();
  await expect(page.getByRole("link", { name: "請輸入解決什麼問題" })).toBeVisible();
  await expect(page.getByRole("link", { name: /【待補】/ })).toBeVisible();
  await expect(page.getByLabel("解決什麼問題")).toBeFocused();
  await expect(page.getByLabel("第 2 項", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("第 1 項", { exact: true })).not.toHaveAttribute("aria-invalid");
  await page.getByLabel("解決什麼問題").fill("補上說明");
  await expect(page.getByLabel("解決什麼問題")).not.toHaveAttribute("aria-invalid");
  await expect(page.getByRole("link", { name: "請輸入解決什麼問題" })).toHaveCount(0);
  expect((await readTool(id)).published).toBe(false);
});

for (const published of [true, false]) {
  test(`兩個分頁同時編輯時不覆蓋對方，輸入留在畫面上（已上架：${published}）`, async ({ page, context }) => {
    const { id } = await createTool("CHECKLIST", `conflict-${published}`, { published });
    const other = await context.newPage();
    await openEditor(page, id);
    await openEditor(other, id);
    await page.getByLabel("名稱", { exact: true }).fill("第一個分頁");
    await expect(page.getByText("草稿已儲存")).toBeVisible();
    await other.getByLabel("名稱", { exact: true }).fill("第二個分頁");
    await expect(button(other, "以我的內容取代")).toBeVisible();
    await expect(other.getByLabel("名稱", { exact: true })).toHaveValue("第二個分頁");
    expect(JSON.stringify((await readTool(id)).draft?.content)).toContain("第一個分頁");
  });
}

test.describe("角色權限", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const { label, allowed } of [{ label: "編輯角色可使用", allowed: true }, { label: "沒有文章權限者不可使用", allowed: false }]) {
    test(label, async ({ page, browser }) => {
      test.setTimeout(90_000);
      const email = `${prefix}-${allowed ? "editor" : "viewer"}@example.com`;
      const password = "e2e-tools-pw-123";
      const { id: roleId } = allowed
        ? await prisma.role.findUniqueOrThrow({ where: { key: "EDITOR" }, select: { id: true } })
        : await prisma.role.create({
          data: { key: `${prefix}-viewer`, name: prefix, perms: { create: { permissionKey: "admin:access" } } },
          select: { id: true },
        });
      const admin = await browser.newContext({ storageState: path.resolve(__dirname, ".auth/user.json") });
      const created = await admin.request.post("/api/users", {
        headers: SAME_ORIGIN, data: { email, password, name: "E2E 工具箱", roleId },
      });
      expect(created.ok(), await created.text()).toBe(true);
      try {
        await login(page, email, password);
        await gotoSettled(page, "/admin/tools");
        const entry = page.getByRole("navigation", { name: "後台功能" }).getByRole("link", { name: "行銷工具箱" });
        const denied = page.getByRole("heading", { name: "無法存取此頁面" });
        if (allowed) {
          await expect(entry).toBeVisible();
          await expect(page.getByRole("heading", { level: 1, name: "行銷工具箱" })).toBeVisible();
          expect((await page.request.get("/api/tools")).status()).toBe(200);
        } else {
          await expect(denied).toBeVisible();
          await expect(entry).toHaveCount(0);
          expect((await page.request.get("/api/tools")).status()).toBe(403);
          expect((await page.request.post("/api/tools", { headers: SAME_ORIGIN, data: {} })).status()).toBe(403);
        }
      } finally {
        await admin.request.delete(`/api/users/${(await created.json()).data.id}`, { headers: SAME_ORIGIN });
        await admin.close();
      }
    });
  }
});

/** 主要區域內看得到的可點元素與輸入框中，尺寸或字級不足的項目。 */
const undersized = (page: Page) => page.getByRole("main").evaluate((main) => {
  const selector = "button, a[href], select, textarea, input:not([type=file]):not([type=hidden])";
  return [...main.querySelectorAll<HTMLElement>(selector)].flatMap((element) => {
    // 勾選框以包住它的標籤為點擊範圍
    const target = element.matches("[type=checkbox]") ? element.closest("label") ?? element : element;
    const { width, height } = target.getBoundingClientRect();
    if (!width || !height) return [];
    const typing = element.matches("select, textarea, input:not([type=checkbox])");
    const small = width < 43.5 || height < 43.5;
    const tiny = typing && parseFloat(getComputedStyle(element).fontSize) < 16;
    const name = element.getAttribute("aria-label") || element.textContent?.trim() || element.id || element.tagName;
    return small || tiny ? [`${name} ${Math.round(width)}×${Math.round(height)}${tiny ? " 字級不足" : ""}`] : [];
  });
});

test("375px 可新增、排序與移除項目", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { id } = await createTool("CHECKLIST", "mobile");
  await openEditor(page, id);
  await button(page, "下移第 1 項").click();
  await expect(button(page, "上移第 2 項")).toBeFocused();
  await expect(page.getByLabel("第 2 項", { exact: true })).toHaveValue(contents.CHECKLIST.items[0].text);
  await button(page, "移除第 1 項").click();
  await expect(page.getByLabel("第 1 項", { exact: true })).toBeFocused();
  await button(page, "新增項目").click();
  await expect(page.getByLabel("第 2 項", { exact: true })).toBeFocused();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("列表與各類型編輯頁在 375 與 1280px 沒有水平捲動，可點範圍足夠", async ({ page }) => {
  test.setTimeout(180_000);
  const directory = process.env.TOOLS_SHOTS_DIR;
  const pages: Array<[name: string, url: string]> = [["list", "/admin/tools"]];
  for (const kind of Object.keys(contents) as Kind[]) {
    const name = kind.toLowerCase();
    const { id } = await createTool(kind, name, { published: kind === "PROMPTS" });
    pages.push([name, `/admin/tools/${id}`]);
  }
  // 互動工具不能由後台新增，每個試算器只能有一筆
  const calculator = await prisma.tool.findUnique({ where: { calculatorKey: "ad-budget" } }) ?? await prisma.tool.create({
    data: {
      slug: `${prefix}-calculator`, kind: "CALCULATOR", calculatorKey: "ad-budget",
      content: {
        ...common("廣告預算試算"), defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12 },
      },
    },
  });
  pages.push(["calculator", `/admin/tools/${calculator.id}`]);

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, url] of pages) {
      await test.step(`${width}px ${name}`, async () => {
        await gotoSettled(page, url);
        await waitForHydrated(name === "list" ? button(page, "新增工具") : page.getByLabel("名稱", { exact: true }));
        if (name === "article") await expect(page.locator("#tool-html")).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        if (directory) await page.screenshot({ path: path.join(directory, `${name}-${width}.png`), fullPage: true });
        expect.soft(await undersized(page), `${width}px ${name}`).toEqual([]);
      });
      if (name === "list") continue;
      await test.step(`${width}px ${name} 預覽`, async () => {
        const response = await page.goto(`${url}/preview`);
        expect(response?.headers()["cache-control"]).toContain("no-store");
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
        // 掛載完成前整頁停用
        await expect(page.locator("[data-site-layout]:not([inert])")).toBeVisible();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        if (directory) await page.screenshot({ path: path.join(directory, `preview-${name}-${width}.png`), fullPage: true });
      });
    }
  }
});
