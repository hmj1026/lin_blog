import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_SITE_LAYOUT, SITE_LAYOUT_REGISTRY, SITE_LAYOUTS, type SiteLayout } from "../../src/modules/site-appearance/domain";
import { loginAsAdmin } from "./helpers/auth";
import { discardHomepageDraft } from "./helpers/page-drafts";
import { publishHomepage } from "./helpers/page-switches";
import { gotoSettled } from "./helpers/streaming";

const shell = (page: Page, layout: SiteLayout) => page.locator(`[data-site-layout="${layout.toLowerCase()}"]`);

/** 由後台版型頁籤改選並發布。 */
async function activate(page: Page, layout: SiteLayout) {
  const { label } = SITE_LAYOUT_REGISTRY[layout];
  await discardHomepageDraft(page);
  await page.goto("/admin/appearance?tab=layout");
  const radio = page.getByRole("radio", { name: new RegExp(`^${label}`) });
  await radio.check();
  await expect(page.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "發布", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "確認發布" }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible({ timeout: 15_000 });
}

/** 由後台開啟版型預覽；只影響這個瀏覽器。 */
async function openPreview(page: Page, layout: SiteLayout) {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance?tab=layout");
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
        await gotoSettled(preview, path);
        await expect(preview.getByRole("contentinfo")).toBeVisible();
        for (const width of [375, 768, 1024, 1280]) {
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

test("依序改選每種版型並發布再切回，發布後對訪客生效",async ({ page, browser }) => {
  await loginAsAdmin(page);
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  try {
    // V9 顯示專業服務區塊時必須有標題才能發布
    await publishHomepage(page, { sectionExtras: { services: { eyebrow: "", title: "專業服務", description: "", links: [], serviceIds: [] } } });
    for (const layout of SITE_LAYOUTS.filter((item) => item !== DEFAULT_SITE_LAYOUT)) {
      await activate(page, layout);
      await gotoSettled(visitorPage, "/");
      await expect(shell(visitorPage, layout)).toBeVisible();
    }
  } catch (error) {
    // 清理失敗只記錄，保留原本的失敗原因
    await publishHomepage(page, { layout: DEFAULT_SITE_LAYOUT }).catch((cleanup) => console.error("還原版型失敗", cleanup));
    throw error;
  }
  await activate(page, DEFAULT_SITE_LAYOUT);
  await gotoSettled(visitorPage, "/");
  await expect(shell(visitorPage, DEFAULT_SITE_LAYOUT)).toBeVisible();
  await visitor.close();
});
