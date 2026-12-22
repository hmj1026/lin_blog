import { expect, test, type Page } from "@playwright/test";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

const EDITORIAL = '[data-site-layout="editorial"]';
const CLASSIC = '[data-site-layout="classic"]';

/** 由後台介面啟用指定版型。 */
async function activate(page: Page, label: string) {
  await page.goto("/admin/appearance");
  await page.getByRole("button", { name: `啟用「${label}」` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "確認啟用" }).click();
  await expect(page.getByRole("status")).toContainText(`已啟用「${label}」版型`);
}

test.describe("版型預覽與切換", () => {
  test("預覽只有管理者看得到，且不顯示草稿文章", async ({ page, browser }) => {
    await loginAsAdmin(page);
    await page.goto("/admin/appearance");
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: "預覽「編輯風」（開新分頁）" }).click();
    const preview = await popup;
    await expect(preview.locator(EDITORIAL)).toBeVisible();

    expect((await preview.goto("/blog/e2e-draft-fixture"))?.status()).toBe(404);

    const visitor = await browser.newContext();
    const visitorPage = await visitor.newPage();
    await gotoSettled(visitorPage, "/");
    await expect(visitorPage.locator(CLASSIC)).toBeVisible();
    await visitor.close();

    await gotoSettled(preview, "/");
    await preview.getByRole("link", { name: "結束預覽" }).click();
    await expect(preview.locator(CLASSIC)).toBeVisible();
  });

  test("啟用與切回立即對訪客生效", async ({ page, browser }) => {
    await loginAsAdmin(page);
    const visitor = await browser.newContext();
    const visitorPage = await visitor.newPage();
    try {
      await activate(page, "編輯風");
      await gotoSettled(visitorPage, "/");
      await expect(visitorPage.locator(EDITORIAL)).toBeVisible();
    } finally {
      await activate(page, "經典");
    }
    await gotoSettled(visitorPage, "/");
    await expect(visitorPage.locator(CLASSIC)).toBeVisible();
    await visitor.close();
  });
});
