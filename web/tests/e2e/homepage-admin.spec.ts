import { expect, test } from "@playwright/test";
import { loginAsAdmin } from "./helpers/auth";

test("鍵盤移動首頁區塊並改標題，重新整理後保留設定", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const headings = page.locator("section[aria-label] > div > h3");
  await expect(headings).toHaveCount(6);
  const name = await headings.first().innerText();
  const title = page.getByLabel(name + "標題", { exact: true });
  const original = await title.inputValue();
  const save = async () => {
    await page.getByRole("button", { name: "儲存首頁設定" }).click();
    await expect(page.getByText("已儲存首頁設定")).toBeVisible();
  };

  try {
    const down = page.getByRole("button", { name: "下移" + name, exact: true });
    await down.focus();
    await page.keyboard.press("Enter");
    await expect(down).toBeFocused();
    await expect(headings.nth(1)).toHaveText(name);
    await title.fill("鍵盤排序測試");
    await save();
    await page.reload();
    await expect(headings.nth(1)).toHaveText(name);
    await expect(title).toHaveValue("鍵盤排序測試");
  } finally {
    await page.reload();
    await expect(headings).toHaveCount(6);
    if (await headings.nth(1).innerText() === name) {
      await page.getByRole("button", { name: "上移" + name, exact: true }).click();
      await title.fill(original);
      await save();
      await expect(headings.first()).toHaveText(name);
    }
  }
});
