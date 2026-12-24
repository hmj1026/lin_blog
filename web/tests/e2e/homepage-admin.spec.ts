import { expect, test } from "@playwright/test";
import { loginAsAdmin } from "./helpers/auth";

test("鍵盤移動首頁區塊並改標題，重新整理後保留草稿", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const headings = page.locator("section[aria-label] > div > h3");
  await expect(headings).toHaveCount(6);
  const name = await headings.first().innerText();
  const title = page.getByLabel(name + "標題", { exact: true });
  const saved = async () => expect(page.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });

  try {
    const down = page.getByRole("button", { name: "下移" + name, exact: true });
    await down.focus();
    await page.keyboard.press("Enter");
    await expect(down).toBeFocused();
    await expect(headings.nth(1)).toHaveText(name);
    await title.fill("鍵盤排序測試");
    await saved();
    await page.reload();
    await expect(headings.nth(1)).toHaveText(name);
    await expect(title).toHaveValue("鍵盤排序測試");
  } finally {
    // 草稿不影響公開內容，捨棄即可還原
    const draft = (await (await page.request.get("/api/page-drafts/homepage")).json()).data;
    if (draft) await page.request.delete("/api/page-drafts/homepage", { data: { revision: draft.revision } });
  }
});
