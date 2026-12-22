import { expect, test } from "@playwright/test";

test.describe("首頁路由", () => {
  test("內部路徑 /home/index 不對外公開", async ({ request }) => {
    expect((await request.get("/home/index")).status()).toBe(404);
    expect((await request.get("/")).status()).toBe(200);
  });

  test("點 logo 回到 /，且「首頁」為作用中", async ({ page }) => {
    await page.goto("/blog");
    await page.getByRole("link", { name: "返回首頁" }).click();

    await expect(page).toHaveURL(/\/$/);
    // 作用中狀態只以樣式呈現
    await expect(page.locator("header nav").getByRole("link", { name: "首頁" })).toHaveClass(/font-semibold/);
    await expect(page.locator("header nav").getByRole("link", { name: "部落格" })).not.toHaveClass(/font-semibold/);
  });
});
