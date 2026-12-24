import { test, expect, type Page } from "@playwright/test";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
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

async function setShowCases(page: Page, showCases: boolean) {
  const response = await page.request.put("/api/site-settings", { headers: SAME_ORIGIN, data: { showCases } });
  expect(response.ok()).toBeTruthy();
}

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
      await page.getByRole("radio", { name: "已發佈" }).check();

      // 沒有選產業時伺服器拒絕發布，已輸入內容保留
      await saveButton(page).click();
      await expect(page.getByTestId("post-form-status")).toContainText("產業");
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
        const body = await (await visitor.request.get(path)).text();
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
