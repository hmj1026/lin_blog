import { test, expect } from "@playwright/test";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { publishPage, readCollaboration } from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

test("後台發布合作邀約與聯絡我，取消發布後公開頁回應 404", async ({ page }) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  const settings = "/api/site-settings";
  const original = await readCollaboration();
  const current = await page.request.get(settings);
  expect(current.ok()).toBeTruthy();
  const { showContact, contactTitle } = (await current.json()).data;
  const title = `測試頁 ${Date.now()}`;

  try {
    // 從未啟用開始，兩次發布都會改變前台啟用狀態
    await publishPage(page, "collaboration", { ...original, seoDescription: null, published: false });
    for (const published of [true, false]) {
      await gotoSettled(page, "/admin/collaboration");
      const editor = page.getByTestId("collaboration-editor-form");
      await editor.getByLabel("標題", { exact: true }).fill(title);
      await editor.getByLabel("前台啟用此頁").setChecked(published);
      await expect(editor.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });
      await editor.getByRole("button", { name: "發布", exact: true }).click();
      const confirm = page.getByRole("dialog", { name: "確認發布的變更" });
      await expect(confirm).toContainText(published ? "會公開" : "會下架，訪客看不到內容");
      await confirm.getByRole("button", { name: "確認發布" }).click();
      await expect(editor.getByText("已發布", { exact: true })).toBeVisible({ timeout: 15_000 });

      await gotoSettled(page, "/admin/inquiries/settings");
      await page.getByLabel("聯絡頁標題").fill(title);
      await page.getByLabel("發布聯絡我頁面").setChecked(published);
      await page.getByRole("button", { name: "儲存設定" }).click();
      await expect(page.getByText("已儲存", { exact: true })).toBeVisible();

      for (const path of ["/collaboration", "/contact"]) {
        const response = await page.goto(path);
        expect(response?.status()).toBe(published ? 200 : 404);
        if (published) await expect(page.getByRole("heading", { name: title })).toBeVisible();
        // SEO 說明留空時不輸出說明，與編輯頁欄位的提示一致
        if (published && path === "/collaboration") await expect(page.locator('meta[name="description"]')).toHaveCount(0);
      }
    }
  } finally {
    await publishPage(page, "collaboration", original);
    const restored = await page.request.put(settings, { headers: SAME_ORIGIN, data: { showContact, contactTitle } });
    expect(restored.ok()).toBeTruthy();
  }
});
