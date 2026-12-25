import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_SITE_LAYOUT, SITE_LAYOUT_REGISTRY, SITE_LAYOUTS, type SiteLayout } from "../../src/modules/site-appearance/domain";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

const shell = (page: Page, layout: SiteLayout) => page.locator(`[data-site-layout="${layout.toLowerCase()}"]`);

/** 由後台介面啟用指定版型。 */
async function activate(page: Page, layout: SiteLayout) {
  const { label } = SITE_LAYOUT_REGISTRY[layout];
  await page.goto("/admin/appearance");
  await page.getByRole("button", { name: `啟用「${label}」` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "確認啟用" }).click();
  // 同頁的其他設定表單各有自己的狀態訊息
  await expect(page.getByRole("region", { name: "版型", exact: true }).getByRole("status")).toContainText(`已啟用「${label}」版型`);
}

/** 由後台開啟版型預覽；只影響這個瀏覽器。 */
async function openPreview(page: Page, layout: SiteLayout) {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: `預覽「${SITE_LAYOUT_REGISTRY[layout].label}」（開新分頁）` }).click();
  const preview = await popup;
  await expect(shell(preview, layout)).toBeVisible();
  return preview;
}

for (const layout of SITE_LAYOUTS) {
  test.describe(`${SITE_LAYOUT_REGISTRY[layout].label}版型`, () => {
    test("預覽只有管理者看得到，且不顯示草稿文章", async ({ page, browser }) => {
      const preview = await openPreview(page, layout);
      expect((await preview.goto("/blog/e2e-draft-fixture"))?.status()).toBe(404);

      const visitor = await browser.newContext();
      const visitorPage = await visitor.newPage();
      await gotoSettled(visitorPage, "/");
      await expect(shell(visitorPage, DEFAULT_SITE_LAYOUT)).toBeVisible();
      await expect(visitorPage.getByRole("complementary", { name: "版型預覽" })).toHaveCount(0);
      await visitor.close();

      await gotoSettled(preview, "/");
      await preview.getByRole("link", { name: "結束預覽" }).click();
      await expect(shell(preview, DEFAULT_SITE_LAYOUT)).toBeVisible();
      await expect(preview.getByRole("complementary", { name: "版型預覽" })).toHaveCount(0);
    });

    test("手機、平板與桌機都沒有水平捲動，且最多一個訂閱表單", async ({ page }) => {
      const preview = await openPreview(page, layout);
      for (const path of ["/", "/blog", "/search", "/privacy"]) {
        // 每頁只載入一次再調整寬度：每次載入都會呼叫後台入口 API，次數過多會被限流
        await gotoSettled(preview, path);
        await expect(preview.getByRole("contentinfo")).toBeVisible();
        for (const width of [375, 768, 1280]) {
          await preview.setViewportSize({ width, height: 900 });
          const overflow = () => preview.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          await expect.poll(overflow, `${path}（${width}px）`).toBe(0);
          const forms = preview.locator("form").filter({ has: preview.getByRole("button", { name: "訂閱電子報" }), visible: true });
          await expect.poll(() => forms.count(), `${path}（${width}px）`).toBeLessThanOrEqual(1);
        }
      }
    });

    test("深色模式套用自己的背景與文字顏色", async ({ page }) => {
      const preview = await openPreview(page, layout);
      /** 主題在 hydration 後才寫入 <html>，須先等到再讀取顏色。 */
      const colors = async (colorScheme: "light" | "dark") => {
        await preview.emulateMedia({ colorScheme });
        await expect(preview.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
        return preview.evaluate(() => {
          const { backgroundColor, color } = getComputedStyle(document.body);
          return { backgroundColor, color };
        });
      };
      await gotoSettled(preview, "/");
      const light = await colors("light");
      const dark = await colors("dark");
      expect(dark.backgroundColor).not.toBe(light.backgroundColor);
      expect(dark.color).not.toBe(light.color);
    });
  });
}

test("依序啟用每種版型再切回，立即對訪客生效", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  try {
    for (const layout of SITE_LAYOUTS.filter((item) => item !== DEFAULT_SITE_LAYOUT)) {
      await activate(page, layout);
      await gotoSettled(visitorPage, "/");
      await expect(shell(visitorPage, layout)).toBeVisible();
    }
  } finally {
    await activate(page, DEFAULT_SITE_LAYOUT);
  }
  await gotoSettled(visitorPage, "/");
  await expect(shell(visitorPage, DEFAULT_SITE_LAYOUT)).toBeVisible();
  await visitor.close();
});
