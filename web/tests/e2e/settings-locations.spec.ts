import { expect, test } from "@playwright/test";
import { SAME_ORIGIN } from "./helpers/auth";
import { pressWhenHydrated } from "./helpers/hydration";
import { readBoxes } from "./helpers/layout";
import { discardHomepageDraft, latestHomepageRevision, restorePublicHomepage } from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

test("經典版文案在外觀與首頁儲存後立即公開，站點設定只留入口", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const { data } = await (await page.request.get("/api/site-settings")).json();
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    await gotoSettled(page, "/admin/appearance");
    const field = page.getByLabel("Hero 主標題", { exact: true });
    await expect(field).toBeEnabled();
    await field.fill("搬移後的主標題");
    await page.getByRole("button", { name: "儲存經典版文案", exact: true }).click();
    await expect(page.getByText(/上次儲存/)).toBeVisible();

    const home = await visitor.newPage();
    await gotoSettled(home, "/");
    await expect(home.getByRole("heading", { level: 1, name: "搬移後的主標題" })).toBeVisible();

    await gotoSettled(page, "/admin/settings");
    await expect(page.getByRole("button", { name: "Hero 區塊", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "其他設定的位置" }).getByRole("link", { name: "外觀與首頁" }))
      .toHaveAttribute("href", "/admin/appearance");
  } finally {
    await visitor.close();
    const restored = await page.request.put("/api/site-settings", { headers: SAME_ORIGIN, data: { heroTitle: data.heroTitle } });
    expect(restored.ok()).toBeTruthy();
  }
});

test("儀表板列出首頁提醒，經典版下標示為準備項目", async ({ page }) => {
  await gotoSettled(page, "/admin");

  const health = page.getByRole("region", { name: "首頁提醒" });
  await expect(health).toContainText("切換版型前的準備項目");
  await expect(health.getByRole("link", { name: "指定精選案例", exact: true })).toHaveAttribute("href", "/admin/appearance");
});

test("關閉案例頁：草稿階段仍公開且預覽已反映，確認發布後才回應 404", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  await gotoSettled(page, "/admin/appearance");
  await discardHomepageDraft(page);
  const since = await latestHomepageRevision(page);
  try {
    await gotoSettled(page, "/admin/appearance#navigation-switches");
    const toggle = page.getByRole("checkbox", { name: "實戰案例：公開案例頁", exact: true });
    await expect(toggle).toBeEnabled();
    await toggle.uncheck();
    await page.getByRole("checkbox", { name: "關於我：公開頁面並顯示在導覽", exact: true }).check();
    await expect(page.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });
    const nav = page.frameLocator("iframe[title='草稿預覽']").getByRole("banner");
    await expect(nav.getByRole("link", { name: "關於我", exact: true })).toHaveCount(1, { timeout: 15_000 });

    const cases = await visitor.newPage();
    expect((await cases.goto("/cases"))?.status()).toBe(200);

    await page.getByRole("button", { name: "發布", exact: true }).click();
    const warning = page.getByRole("dialog", { name: "發布會改變頁面是否公開" });
    await expect(warning).toContainText("404");
    await warning.getByRole("button", { name: "確認發布", exact: true }).click();
    await expect(page.getByText("已發布", { exact: true })).toBeVisible({ timeout: 15_000 });
    expect((await cases.goto("/cases"))?.status()).toBe(404);
  } finally {
    await visitor.close();
    await restorePublicHomepage(page, since);
  }
});

test("文章列表可只看已發布且未分類的文章", async ({ page }) => {
  await gotoSettled(page, "/admin/posts?status=PUBLISHED&category=none");

  await expect(page.getByRole("combobox", { name: "分類", exact: true })).toHaveValue("none");
  await expect(page.getByRole("combobox", { name: "狀態", exact: true })).toHaveValue("PUBLISHED");
});

test("活動紀錄依目前篩選匯出 CSV", async ({ page }) => {
  await gotoSettled(page, "/admin/audit?resource=site-settings");
  const button = page.getByRole("button", { name: "匯出 CSV", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "確認匯出", exact: true }).click(),
  ]);

  expect(download.suggestedFilename()).toMatch(/^audit-\d{4}-\d{2}-\d{2}\.csv$/);
});

test("活動紀錄在 375px 以白話呈現並可用鍵盤展開細節，由儀表板開啟時已套用高風險", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoSettled(page, "/admin");
  await page.getByRole("link", { name: /筆高風險操作$/ }).click();
  await expect(page).toHaveURL(/\/admin\/audit\?from=.+&to=.+&level=high$/);
  await expect(page.getByRole("combobox", { name: "風險等級", exact: true })).toHaveValue("high");
  // 其他測試同時會留下紀錄，筆數是否一致由整合測試驗證
  await expect(page.getByText(/^共 \d+ 筆/)).toBeVisible();

  // 登入本身會留下紀錄，清單一定有內容
  await gotoSettled(page, "/admin/audit");
  const item = page.getByRole("list", { name: "活動紀錄清單" }).getByRole("listitem").first();
  const summary = item.getByText("技術細節", { exact: true });
  await pressWhenHydrated(summary, "Enter");
  await expect(item.getByText("內容識別碼", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // 套用篩選後多出「清除」，欄位高度不變並與按鈕底部對齊
  const filters = page.getByRole("form", { name: "活動紀錄篩選" });
  const since = filters.getByLabel("起日");
  const level = filters.getByRole("combobox", { name: "風險等級", exact: true });
  const apply = filters.getByRole("button", { name: "套用篩選", exact: true });
  const clear = filters.getByRole("link", { name: "清除", exact: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  const plain = await readBoxes({ level });
  await gotoSettled(page, "/admin/audit?level=high");
  const wide = await readBoxes({ since, level, apply, clear });
  expect(wide.level.height).toBeCloseTo(plain.level.height, 0);
  expect(wide.since.y).toBeCloseTo(wide.level.y, 0);
  for (const box of [wide.since, wide.apply, wide.clear]) {
    expect(box.y + box.height).toBeCloseTo(wide.level.y + wide.level.height, 0);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await apply.click({ trial: true });
  await clear.click();
  await expect(page).toHaveURL(/\/admin\/audit$/);
});
