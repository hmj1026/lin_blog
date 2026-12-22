import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, loginAsAdmin } from "./helpers/auth";

test.describe("公開頁的後台入口", () => {
  test("匿名訪客看不到後台入口", async ({ page }) => {
    const html = await (await page.request.get("/")).text();
    expect(html).not.toContain('href="/admin"');

    const entry = page.waitForResponse("**/api/session/admin-entry");
    await page.goto("/");
    expect((await (await entry).json()).data).toEqual({ adminUser: null });
    await expect(page.locator("header a[href='/admin']")).toHaveCount(0);
  });

  test("管理者的伺服器 HTML 不含身分，入口在瀏覽器端出現", async ({ page }) => {
    await loginAsAdmin(page);

    // 帶著登入 cookie 取得的 HTML 與匿名版相同，才能被共用快取
    const html = await (await page.request.get("/")).text();
    expect(html).not.toContain('href="/admin"');
    expect(html).not.toContain(E2E_ADMIN_EMAIL);

    await page.goto("/");
    await page.locator("header summary").click();
    await expect(page.locator("header").getByRole("link", { name: "後台" })).toBeVisible();
    await expect(page.locator("header").getByRole("link", { name: "登出" })).toBeVisible();
  });
});
