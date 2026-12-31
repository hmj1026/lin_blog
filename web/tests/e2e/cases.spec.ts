import { test, expect, type Page } from "@playwright/test";
import { Prisma } from "@prisma/client";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { DEFAULT_HOMEPAGE } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { loadDatabaseUrl } from "./helpers/db";
import { setPageSwitches } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

const BRAND = "E2E機密品牌";
const SOURCE_NOTE = "E2E內部來源備註";

/** 測試資料庫可能已清空預設產業，沒有時以後台 API 建立。 */
async function ensureIndustry(page: Page, name: string, slug: string) {
  const list = async () => (await (await page.request.get("/api/admin/industries")).json()).data as Array<{ id: string; slug: string }>;
  if (!(await list()).some((industry) => industry.slug === slug)) {
    const created = await page.request.post("/api/admin/industries", { headers: SAME_ORIGIN, data: { name, slug, enabled: true } });
    expect(created.ok()).toBeTruthy();
  }
  return (await list()).find((industry) => industry.slug === slug)!.id;
}

const setShowCases = (page: Page, showCases: boolean) => setPageSwitches(page, { showCases });

async function fillCase(page: Page, slug: string, title: string) {
  await gotoSettled(page, "/admin/cases/new");
  // hydration 前欄位停用
  await expect(page.getByLabel("產業")).toBeEnabled();
  await page.locator("#post-title").fill(title);
  await page.locator("#post-slug").fill(slug);
  await page.locator("#post-excerpt").fill("案例摘要");
  await page.locator(".tiptap.ProseMirror").first().fill("案例內容");
}

const saveButton = (page: Page) => page.getByRole("button", { name: "儲存", exact: true });

test.describe("實戰案例", () => {
  test.describe.configure({ mode: "serial" });

  test("後台建立並發布案例，前台可篩選，未公開資料不出現", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);
    await ensureIndustry(page, "醫療服務", "medical");
    const slug = `case-${Date.now()}`;
    const title = `實戰案例測試 ${slug}`;
    let id = "";

    try {
      await fillCase(page, slug, title);
      const published = page.getByRole("radio", { name: "已發佈" });
      await published.click();
      await expect(page.getByRole("alert").filter({ hasText: "發布前請修正" })).toContainText("產業");
      await expect(published).not.toBeChecked();
      await expect(page.locator("#post-title")).toHaveValue(title);

      await page.getByLabel("產業").selectOption({ label: "醫療服務" });
      await page.getByRole("button", { name: "新增指標" }).click();
      const metric = page.getByRole("group", { name: "第 1 筆指標" });
      await metric.getByLabel("名稱").fill("自然觸及");
      await metric.getByLabel("數值").fill("+804");
      await metric.getByLabel("統計期間").fill("2026 上半年");
      await metric.getByLabel("口徑（公開）").fill("平台後台數據");
      await metric.getByLabel("來源備註（僅後台）").fill(SOURCE_NOTE);
      await metric.getByRole("checkbox", { name: "公開第 1 筆指標" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "確認公開" }).click();
      await page.getByLabel("品牌名稱", { exact: true }).fill(BRAND);
      await published.check();

      const saved = page.waitForResponse((res) => res.url().endsWith("/api/posts") && res.request().method() === "POST" && res.ok());
      await saveButton(page).click();
      id = (await (await saved).json()).data.id;
      await expect(page).toHaveURL(/\/admin\/cases$/);
      await expect(page.getByRole("link", { name: title })).toBeVisible();
      await gotoSettled(page, "/admin/posts");
      await expect(page.getByRole("link", { name: title })).toHaveCount(0);

      await gotoSettled(page, "/cases");
      const card = page.locator(`a[href="/cases/${slug}"]`);
      await expect(card).toContainText("+804");
      await expect(card).toContainText("醫療服務");
      await page.getByRole("navigation", { name: "依產業篩選" }).getByRole("link", { name: "醫療服務" }).click();
      await expect(page).toHaveURL(/\/cases\?industry=medical$/);
      await page.reload();
      await expect(card).toBeVisible();
      await card.click();
      await expect(page).toHaveURL(new RegExp(`/cases/${slug}$`));
      await expect(page.getByRole("region", { name: "案例摘要" })).toContainText("平台後台數據");
      await page.goBack();
      await expect(page).toHaveURL(/\/cases\?industry=medical$/);

      for (const path of ["/cases", `/cases/${slug}`, `/api/posts/${id}`, "/feed.xml", "/sitemap.xml", "/api/search?q=案例"]) {
        // 不帶登入狀態，取得訪客看到的原始回應
        const visitor = await page.context().browser()!.newContext({ baseURL: "http://localhost:3000", storageState: { cookies: [], origins: [] } });
        const response = await visitor.request.get(path);
        // 回應失敗時內容本來就不含機密，先確認真的取得了頁面
        expect(response.status(), path).toBe(200);
        const body = await response.text();
        expect(body, path).not.toContain(BRAND);
        expect(body, path).not.toContain(SOURCE_NOTE);
        await visitor.close();
      }

      await gotoSettled(page, "/blog");
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
      await gotoSettled(page, `/blog/${slug}`);
      await expect(page).toHaveURL(new RegExp(`/cases/${slug}$`));

      const redirect = await page.request.get("/portfolio?from=old", { maxRedirects: 0 });
      expect(redirect.status()).toBe(301);
      expect(redirect.headers()["cache-control"]).toContain("no-store");
      expect(redirect.headers().location).toMatch(/\/cases\?from=old$/);

      await setShowCases(page, false);
      for (const path of ["/cases", `/cases/${slug}`, "/portfolio"]) {
        expect((await page.request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
      }
      expect(await (await page.request.get("/sitemap.xml")).text()).not.toContain("/cases");
      await setShowCases(page, true);
      expect((await page.request.get(`/cases/${slug}`)).status()).toBe(200);
    } finally {
      await setShowCases(page, true);
      if (id) await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
    }
  });

  test("後台指定精選案例後，編輯風與筆記風首頁顯示；關閉案例頁即隱藏", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);
    const industryId = await ensureIndustry(page, "醫療服務", "medical");
    const slug = `case-featured-${Date.now()}`;
    const title = `精選案例測試 ${slug}`;
    const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
      slug, title, excerpt: "摘要", content: "<p>內容</p>", type: "CASE", status: "PUBLISHED", industryId,
      metrics: [{ name: "詢問數", value: "+52", period: "2026", basis: "表單", sourceNote: SOURCE_NOTE, public: true }],
    } });
    const { data } = await created.json();
    const prisma = createPrismaClient(loadDatabaseUrl());
    const original = await prisma.siteAppearance.findUnique({ where: { key: "default" } });
    const sections = DEFAULT_HOMEPAGE.sections.map((section) => (section.key === "cases" ? { ...section, caseId: data.id } : section));

    try {
      const saved = await page.request.put("/api/site-appearance/homepage", {
        headers: SAME_ORIGIN, data: { sections, navItems: DEFAULT_HOMEPAGE.navItems },
      });
      expect(saved.ok()).toBeTruthy();
      await gotoSettled(page, "/admin/appearance");
      await expect(page.getByRole("region", { name: "精選案例" }).getByLabel("指定案例")).toHaveValue(data.id);

      for (const layout of ["EDITORIAL", "NOTEBOOK"]) {
        await page.request.post("/api/preview/layout", { form: { layout }, headers: SAME_ORIGIN, maxRedirects: 0 });
        await gotoSettled(page, "/");
        const region = page.locator("#main-content").getByRole("region", { name: "精選案例" });
        await expect(region.getByRole("link", { name: new RegExp(title) })).toHaveAttribute("href", `/cases/${slug}`);
        await expect(region).toContainText("+52");
        expect(await page.content()).not.toContain(SOURCE_NOTE);
        await page.setViewportSize({ width: 320, height: 800 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), layout).toBe(0);
        await page.setViewportSize({ width: 1280, height: 800 });
      }

      await setShowCases(page, false);
      await gotoSettled(page, "/");
      await expect(page.locator("#main-content").getByRole("region", { name: "精選案例" })).toHaveCount(0);
    } finally {
      await setShowCases(page, true);
      if (original) {
        const { homeSections, navItems } = original;
        await prisma.siteAppearance.update({
          where: { key: "default" }, data: { homeSections: homeSections ?? Prisma.DbNull, navItems: navItems ?? Prisma.DbNull },
        });
      } else {
        await prisma.siteAppearance.delete({ where: { key: "default" } });
      }
      await prisma.$disconnect();
      await page.request.delete(`/api/posts/${data.id}`, { headers: SAME_ORIGIN });
    }
  });

  test("變更中的成果數字與品牌名稱，發布前不公開；發布後只出現選擇公開的項目", async ({ page, browser }) => {
    test.setTimeout(60_000);
    await loginAsAdmin(page);
    const industryId = await ensureIndustry(page, "醫療服務", "medical");
    const key = Date.now();
    const slug = `case-pending-${key}`;
    const [publicValue, privateValue] = [`公開數字${key}`, `不公開數字${key}`];
    const created = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: {
      slug, title: `案例變更 ${key}`, excerpt: "摘要", content: "<p>內容</p>", type: "CASE", status: "PUBLISHED", industryId,
    } });
    expect(created.ok()).toBeTruthy();
    const { id } = (await created.json()).data;
    const visitor = await browser.newContext({ baseURL: "http://localhost:3000", storageState: { cookies: [], origins: [] } });
    const paths = ["/cases", `/cases/${slug}`, `/api/posts/${id}`, "/api/posts", "/feed.xml", "/sitemap.xml",
      `/api/search?q=${key}`, `/api/search?q=${encodeURIComponent(publicValue)}`, `/api/search?q=${encodeURIComponent(BRAND)}`];
    const expectHidden = async (texts: string[]) => {
      for (const path of paths) {
        const response = await visitor.request.get(path);
        // 回應失敗時內容本來就不含機密，先確認真的取得了頁面
        expect(response.status(), path).toBe(200);
        const body = await response.text();
        for (const text of texts) expect(body, path).not.toContain(text);
      }
    };
    try {
      const { updatedAt } = (await (await page.request.get(`/api/posts/${id}`)).json()).data;
      const metric = { name: "詢問數", period: "2026", basis: "表單", sourceNote: SOURCE_NOTE };
      const saved = await page.request.put(`/api/posts/${id}/draft`, { headers: SAME_ORIGIN, data: {
        revision: 0, publicRevision: Date.parse(updatedAt),
        content: {
          slug, title: `案例變更 ${key}`, excerpt: "摘要", content: "<p>內容</p>", type: "CASE", industryId, brandName: BRAND, brandPublic: false,
          metrics: [{ ...metric, value: publicValue, public: true }, { ...metric, value: privateValue, public: false }],
        },
      } });
      expect(saved.ok()).toBeTruthy();
      await expectHidden([publicValue, privateValue, BRAND, SOURCE_NOTE]);

      const { revision } = (await saved.json()).data;
      expect((await page.request.post(`/api/posts/${id}/draft/publish`, { headers: SAME_ORIGIN, data: { revision } })).ok()).toBeTruthy();
      expect(await (await visitor.request.get(`/cases/${slug}`)).text()).toContain(publicValue);
      await expectHidden([privateValue, BRAND, SOURCE_NOTE]);
    } finally {
      await visitor.close();
      await page.request.delete(`/api/posts/${id}`, { headers: SAME_ORIGIN });
    }
  });

  test("範例標記擋下發布，草稿訪客看不到", async ({ page }) => {
    await loginAsAdmin(page);
    const industryId = await ensureIndustry(page, "醫療服務", "medical");
    const slug = `case-sample-${Date.now()}`;
    const base = { slug, title: "【範例】案例", excerpt: "摘要", content: "<p>內容</p>", type: "CASE", industryId };

    const rejected = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: { ...base, status: "PUBLISHED" } });
    expect(rejected.status()).toBe(400);
    expect((await rejected.json()).message).toContain("【範例】");

    const draft = await page.request.post("/api/posts", { headers: SAME_ORIGIN, data: { ...base, status: "DRAFT" } });
    const { data } = await draft.json();
    try {
      await page.context().clearCookies();
      expect((await page.request.get(`/cases/${slug}`)).status()).toBe(404);
    } finally {
      await loginAsAdmin(page);
      await page.request.delete(`/api/posts/${data.id}`, { headers: SAME_ORIGIN });
    }
  });
});
