import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_HOMEPAGE, type Homepage } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

/** 由後台開啟編輯風預覽；預覽只影響這個瀏覽器，不改變訪客看到的版型。 */
async function openEditorialPreview(page: Page) {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "預覽「編輯風」（開新分頁）" }).click();
  const preview = await popup;
  await expect(preview.locator("[data-editorial-home]")).toBeVisible();
  return preview;
}

async function saveHomepage(page: Page, homepage: Homepage) {
  // 後台寫入 API 只接受本站送出的請求；瀏覽器會自動帶 Origin，直接呼叫 API 則要自行附上
  const response = await page.request.put("/api/site-appearance/homepage", {
    data: homepage, headers: { origin: new URL(page.url()).origin },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

test.describe("編輯風前台", () => {
  test("手機、平板與桌機都沒有水平捲動，且最多一個訂閱表單", async ({ page }) => {
    const preview = await openEditorialPreview(page);
    for (const width of [375, 768, 1280]) {
      await preview.setViewportSize({ width, height: 900 });
      for (const path of ["/", "/blog", "/search", "/privacy"]) {
        await gotoSettled(preview, path);
        await expect(preview.getByRole("contentinfo")).toBeVisible();
        const overflow = await preview.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${path}（${width}px）`).toBe(0);
        const forms = preview.locator("form").filter({ has: preview.getByRole("button", { name: "訂閱電子報" }), visible: true });
        expect(await forms.count(), `${path}（${width}px）`).toBeLessThanOrEqual(1);
      }
    }
  });

  test("手機選單可只用鍵盤開啟、換頁與關閉", async ({ page }) => {
    const preview = await openEditorialPreview(page);
    await preview.setViewportSize({ width: 375, height: 800 });
    const button = preview.getByRole("button", { name: "選單" });
    const menu = preview.getByRole("navigation", { name: "手機選單" });

    await button.focus();
    await preview.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await preview.keyboard.press("Tab");
    await expect(menu.getByRole("link").first()).toBeFocused();
    await preview.keyboard.press("Enter");
    await expect(preview).toHaveURL(/\/blog$/);
    await expect(menu).toBeHidden();

    await button.press("Enter");
    await expect(menu).toBeVisible();
    await preview.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
  });

  test("區塊的文案、順序與顯示由後台設定決定", async ({ page }) => {
    const homepage = structuredClone(DEFAULT_HOMEPAGE);
    const section = (key: string) => homepage.sections.find((item) => item.key === key)!;
    Object.assign(section("hero"), { title: "E2E 主標題", links: [{ label: "看文章", href: "/blog" }] });
    Object.assign(section("latest"), { title: "E2E 最新", count: 1 });
    Object.assign(section("about"), { title: "E2E 關於" });
    section("topics").enabled = false;
    homepage.sections = [section("about"), ...homepage.sections.filter((item) => item.key !== "about")];

    const preview = await openEditorialPreview(page);
    try {
      await saveHomepage(page, homepage);
      await gotoSettled(preview, "/");
      const names = await preview.locator("[data-editorial-home] > section").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
      expect(names.slice(0, 2)).toEqual(["E2E 關於", "E2E 主標題"]);
      expect(names).toContain("E2E 最新");
      expect(names).not.toContain(section("topics").title);
      await expect(preview.getByRole("region", { name: "E2E 最新" }).getByRole("listitem")).toHaveCount(1);
      await expect(preview.getByRole("region", { name: "E2E 主標題" }).getByRole("link", { name: "看文章" })).toHaveAttribute("href", "/blog");
    } finally {
      await saveHomepage(page, DEFAULT_HOMEPAGE);
    }
  });
});
