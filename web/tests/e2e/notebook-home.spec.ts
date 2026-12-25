import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_HOMEPAGE, type Homepage } from "../../src/modules/site-appearance/domain/homepage";
import { loginAsAdmin } from "./helpers/auth";
import { pressWhenHydrated } from "./helpers/hydration";
import { gotoSettled } from "./helpers/streaming";

/** 由後台開啟版型預覽；只影響這個瀏覽器，不改變訪客看到的版型。 */
async function openPreview(page: Page, label: string) {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: `預覽「${label}」（開新分頁）` }).click();
  const preview = await popup;
  await expect(preview.getByRole("complementary", { name: "版型預覽" })).toBeVisible();
  return preview;
}

async function saveHomepage(page: Page, homepage: Homepage) {
  const response = await page.request.put("/api/site-appearance/homepage", {
    data: homepage, headers: { origin: new URL(page.url()).origin },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

/** 主視覺與最新文章都有內容的首頁。 */
function content() {
  const homepage = structuredClone(DEFAULT_HOMEPAGE);
  const section = (key: string) => homepage.sections.find((item) => item.key === key)!;
  Object.assign(section("hero"), { eyebrow: "E2E 眉標", sticker: "E2E 貼紙", title: "E2E 筆記主標題", links: [{ label: "看文章", href: "/blog" }] });
  Object.assign(section("latest"), { title: "E2E 最新", count: 4 });
  return homepage;
}

const overflow = (page: Page) => () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const paper = (page: Page) => page.locator("#main-content").evaluate((main) => {
  const { backgroundColor, maxWidth, borderTopWidth } = getComputedStyle(main);
  return { backgroundColor, maxWidth, borderTopWidth };
});

test.describe("筆記風前台", () => {
  test("手機、平板寬度只有一個主標題、沒有水平捲動，手機選單可只用鍵盤操作", async ({ page }) => {
    const preview = await openPreview(page, "筆記風");
    try {
      await saveHomepage(page, content());
      await gotoSettled(preview, "/");
      await expect(preview.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(preview.getByText("E2E 貼紙")).toBeVisible();
      // 一大多小：清單比篇數少一則
      const latest = preview.getByRole("region", { name: "E2E 最新" });
      await expect(latest.getByRole("listitem")).toHaveCount(await latest.getByRole("link").filter({ has: preview.getByRole("heading", { level: 3 }) }).count() - 1);
      for (const width of [320, 375, 768]) {
        await preview.setViewportSize({ width, height: 800 });
        await expect.poll(overflow(preview), `${width}px`).toBe(0);
      }

      await preview.setViewportSize({ width: 320, height: 800 });
      const button = preview.getByRole("button", { name: "選單" });
      const menu = preview.getByRole("navigation", { name: "手機選單" });
      await pressWhenHydrated(button, "Enter");
      await expect(menu).toBeVisible();
      await preview.keyboard.press("Tab");
      await expect(menu.getByRole("link").first()).toBeFocused();
      await preview.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(button).toBeFocused();
    } finally {
      await saveHomepage(page, DEFAULT_HOMEPAGE);
    }
  });

  test("內頁使用相同的紙張樣式，切回編輯風後不套用，內容不需重填", async ({ page }) => {
    const preview = await openPreview(page, "筆記風");
    try {
      await saveHomepage(page, content());
      await gotoSettled(preview, "/");
      await expect(preview.getByRole("heading", { level: 1, name: "E2E 筆記主標題" })).toBeVisible();
      const home = await paper(preview);
      expect(home).toMatchObject({ maxWidth: "1080px", borderTopWidth: "1px" });
      for (const path of ["/blog", "/search", "/privacy"]) {
        await gotoSettled(preview, path);
        expect(await paper(preview), path).toEqual(home);
      }

      const editorial = await openPreview(page, "編輯風");
      await gotoSettled(editorial, "/");
      await expect(editorial.getByRole("heading", { level: 1, name: "E2E 筆記主標題" })).toBeVisible();
      expect(await paper(editorial)).toMatchObject({ maxWidth: "none", borderTopWidth: "0px" });
    } finally {
      await saveHomepage(page, DEFAULT_HOMEPAGE);
    }
  });
});
