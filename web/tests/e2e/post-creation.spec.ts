import { test, expect } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

test.describe("Admin Panel - 未登入", () => {
  test("未登入時重導向至登入頁", async ({ page }) => {
    await gotoSettled(page, "/admin");
    await page.waitForURL("**/login**");
    expect(page.url()).toContain("/login");
  });

  test("輸入錯誤密碼顯示錯誤訊息", async ({ page }) => {
    await gotoSettled(page, "/login");
    await page.fill("input[type='email'], input[name='email']", E2E_ADMIN_EMAIL);
    await page.fill("input[type='password']", "wrongpassword");
    await page.click("button[type='submit']");

    // 等待實際渲染的錯誤訊息（web/src/app/login/page.tsx），而非固定等待後
    // 才檢查是否仍留在登入頁。
    await expect(page.getByText("帳號或密碼錯誤")).toBeVisible();
    expect(page.url()).toContain("/login");
  });
});

test.describe("Media Upload - 頁面載入", () => {
  test("媒體頁需要登入", async ({ page }) => {
    await gotoSettled(page, "/admin/media");
    await page.waitForURL("**/login**");
    expect(page.url()).toContain("/login");
  });
});

test.describe("SEO 與 Meta", () => {
  test("首頁有正確的 title", async ({ page }) => {
    await gotoSettled(page, "/");
    const { data } = await (await page.request.get("/api/site-settings")).json();
    await expect(page).toHaveTitle(data.siteName ? `${data.siteName} | ${data.siteTagline || "內容策略、設計與社群洞察"}` : new URL(page.url()).hostname);
  });

  test("首頁有 meta description", async ({ page }) => {
    await gotoSettled(page, "/");
    const metaDescription = page.locator('meta[name="description"]');
    await expect(metaDescription).toHaveCount(1);
  });
});

test.describe("響應式設計", () => {
  test("手機版首頁可正常載入", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoSettled(page, "/");
    await expect(page.locator("h1")).toBeVisible();
  });

  test("平板版首頁可正常載入", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await gotoSettled(page, "/");
    await expect(page.locator("h1")).toBeVisible();
  });
});
