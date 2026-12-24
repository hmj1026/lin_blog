import { test, expect } from "@playwright/test";
import { loginAsAdmin, SAME_ORIGIN } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

test("後台發布合作邀約與聯絡我，取消發布後公開頁回應 404", async ({ page }) => {
  test.setTimeout(90_000);
  await loginAsAdmin(page);
  const collaboration = "/api/site-pages/collaboration";
  const settings = "/api/site-settings";
  const read = async (url: string) => {
    const response = await page.request.get(url);
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data;
  };
  const original = await read(collaboration);
  const { showContact, contactTitle } = await read(settings);
  const title = `測試頁 ${Date.now()}`;

  try {
    for (const published of [true, false]) {
      await gotoSettled(page, "/admin/collaboration");
      const editor = page.getByTestId("collaboration-editor-form");
      await editor.getByLabel("標題", { exact: true }).fill(title);
      await editor.getByLabel("發布此頁").setChecked(published);
      await editor.getByRole("button", { name: "儲存", exact: true }).click();
      await expect(editor.getByText("已儲存")).toBeVisible();

      await gotoSettled(page, "/admin/inquiries/settings");
      await page.getByLabel("聯絡頁標題").fill(title);
      await page.getByLabel("發布聯絡我頁面").setChecked(published);
      await page.getByRole("button", { name: "儲存設定" }).click();
      await expect(page.getByText("已儲存", { exact: true })).toBeVisible();

      for (const path of ["/collaboration", "/contact"]) {
        const response = await page.goto(path);
        expect(response?.status()).toBe(published ? 200 : 404);
        if (published) await expect(page.getByRole("heading", { name: title })).toBeVisible();
      }
    }
  } finally {
    const restored = await Promise.all([
      page.request.put(collaboration, { headers: SAME_ORIGIN, data: original }),
      page.request.put(settings, { headers: SAME_ORIGIN, data:{ showContact, contactTitle } }),
    ]);
    for (const response of restored) expect(response.ok()).toBeTruthy();
  }
});
