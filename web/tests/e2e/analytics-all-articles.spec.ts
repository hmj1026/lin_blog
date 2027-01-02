import { expect, test } from "@playwright/test";
import { ARTICLE_TODO_LABELS } from "../../src/modules/traffic-reports/client";
import { AUTH_FILE } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

test.use({ storageState: AUTH_FILE });

test("全部文章分析、CSV 匯出與版面", async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 500) serverErrors.push(`${response.status()} ${response.url()}`); });

  await gotoSettled(page, "/admin/analytics");
  const navigation = page.getByRole("navigation", { name: "流量分析檢視" });
  await expect(navigation.getByRole("link", { name: "流量總覽" })).toBeVisible();
  await navigation.getByRole("link", { name: "全部文章分析" }).click();
  await expect(page).toHaveURL(/tab=articles/);
  await expect(page.getByRole("heading", { name: "彙總" })).toBeVisible();
  for (const label of Object.values(ARTICLE_TODO_LABELS)) {
    await expect(page.getByRole("link", { name: new RegExp(label) })).toBeVisible();
  }
  for (const name of ["分組比較", "依內容類型比較", "依分類比較", "全部文章總表"]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  const exportLink = page.getByRole("link", { name: "匯出 CSV" });
  await expect(exportLink).toBeVisible();
  const href = await exportLink.getAttribute("href");
  expect(href).toMatch(/^\/api\/admin\/analytics\/articles\/export\?/);
  const response = await page.request.get(href!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = await response.body();
  expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(body.subarray(3).toString("utf8").split(/\r?\n/)[0]).toMatch(/^"標題","類型","代稱","分類","發布日期","更新日期"/);

  await page.getByRole("link", { name: /缺封面或搜尋描述/ }).click();
  await expect(page).toHaveURL(/issue=missing-meta/);
  await page.getByRole("region", { name: "全部文章總表" }).getByRole("link", { name: "最後更新日" }).click();
  await expect(page).toHaveURL(/sort=updatedAt/);

  for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(viewport);
    await gotoSettled(page, "/admin/analytics?tab=articles");
    await expect(page.getByRole("heading", { name: "全部文章總表" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});
