import { expect, test, type Page } from "@playwright/test";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

/** 在指定的驗收目錄記錄實際主題畫面。 */
async function captureThemes(page: Page, name: string) {
  if (!process.env.SHOTS_83) return;
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect.poll(() => page.locator("html").evaluate((el) => el.classList.contains("dark"))).toBe(theme === "dark");
    await page.screenshot({ path: `${process.env.SHOTS_83}/${name}-${theme}.png` });
  }
}

test("後台設定作者與標誌，公開文章同步更新且清除後使用站名", async ({ page, browser }) => {
  test.setTimeout(90000);
  await loginAsAdmin(page);
  const { data } = await (await page.request.get("/api/site-settings")).json();
  const visitor = await browser.newPage();
  const save = async () => {
    await page.getByRole("button", { name: "儲存變更" }).click();
    await expect(page.getByText(/上次儲存/)).toBeVisible();
  };
  try {
    await gotoSettled(page, "/admin/settings");
    await page.getByLabel("站點名稱").fill("星光筆記");
    await page.getByRole("button", { name: "作者與品牌" }).click();
    await page.getByLabel("作者名稱").fill("陳小雨");
    await page.getByLabel("作者頭銜").fill("專欄主編");
    for (const [label, file] of [["作者頭像", "rituals"], ["品牌標誌", "system"]]) {
      await page.getByLabel(label, { exact: true }).setInputFiles(`public/images/${file}.svg`);
      await page.getByRole("button", { name: "套用並上傳" }).click();
      await expect(page.getByRole("button", { name: `更換${label}` })).toBeVisible();
    }
    const preview = page.getByRole("complementary", { name: "作者與品牌預覽" });
    for (const alt of ["陳小雨的頭像", "星光筆記的品牌標誌"]) {
      await expect.poll(() => preview.getByAltText(alt).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    await captureThemes(page, "admin");
    await save();
    await gotoSettled(visitor, "/blog");
    await expect(visitor.getByText("陳小雨").first()).toBeVisible();
    const href = await visitor.locator('a[href^="/blog/"]').first().getAttribute("href");
    await gotoSettled(visitor, href!);
    const header = visitor.locator("article header").first();
    await expect(header.getByText("專欄主編")).toBeVisible();
    await expect(header.getByAltText("陳小雨的頭像")).toHaveJSProperty("complete", true);
    await expect(visitor.locator("header").first().getByAltText("星光筆記的品牌標誌")).toBeVisible();
    const article = await visitor.locator('script[type="application/ld+json"]').first().textContent();
    expect(JSON.parse(article!).author.name).toBe("陳小雨");
    const feed = await visitor.request.get("/feed.xml");
    expect(await feed.text()).toContain("<author>陳小雨</author>");
    expect(await visitor.content()).not.toContain("Lin Admin");
    await captureThemes(visitor, "article");
    await page.getByLabel("作者名稱").clear();
    await page.getByLabel("作者頭銜").clear();
    for (const label of ["作者頭像", "品牌標誌"]) {
      await page.getByRole("button", { name: `移除${label}` }).click();
    }
    await save();
    await gotoSettled(visitor, href!);
    await expect(header.getByText("星光", { exact: true })).toBeVisible();
    await expect(header.getByText("星光筆記")).toBeVisible();
    await expect(header.getByText(/專欄主編|^作者$/)).toHaveCount(0);
    await expect(visitor.getByAltText("星光筆記的品牌標誌")).toHaveCount(0);
  } finally {
    await visitor.close();
    const { siteName, authorName, authorTitle, authorAvatar, brandLogo } = data;
    const restored = await page.request.put("/api/site-settings", { data: { siteName, authorName, authorTitle, authorAvatar, brandLogo } });
    expect(restored.ok()).toBeTruthy();
  }
});
