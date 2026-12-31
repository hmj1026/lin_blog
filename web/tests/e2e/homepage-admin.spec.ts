import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { pressWhenHydrated, waitForHydrated } from "./helpers/hydration";
import { loginAsAdmin } from "./helpers/auth";
import { readBoxes } from "./helpers/layout";
import { discardHomepageDraft } from "./helpers/page-drafts";

test("預覽中斷後仍能連續編輯並自動儲存，重新載入顯示最新標題", async ({ page }) => {
  await loginAsAdmin(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/appearance");
  const edit = page.getByRole("button", { name: "編輯主視覺", exact: true });
  await waitForHydrated(edit);
  await edit.click();
  const title = page.getByLabel("主視覺標題", { exact: true });
  const preview = page.frameLocator("iframe[title='草稿預覽']");
  const retry = page.getByRole("button", { name: "重新載入預覽" });
  try {
    await expect(preview.getByRole("contentinfo")).toBeVisible();
    await page.route("**/admin/preview/homepage**", route => route.abort(), { times: 1 });
    await title.fill("中斷預覽");
    await page.getByLabel("顯示主視覺").check();
    await expect(retry).toBeVisible({ timeout: 15_000 });
    for (const value of ["第一次修改", "第二次修改"]) {
      await title.fill(value);
      await expect(page.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });
      await expect(title).toHaveValue(value);
    }
    await retry.click();
    await expect(preview.getByRole("heading", { name: "第二次修改" })).toBeVisible();
    await expect(retry).toBeHidden();
  } finally {
    await discardHomepageDraft(page);
  }
});

test("鍵盤移動首頁區塊並改標題，重新整理後保留草稿", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const headings = page.locator("section[aria-label] > div > h3");
  await expect(headings).toHaveCount(7);
  const name = await headings.first().innerText();
  const title = page.getByLabel(name + "標題", { exact: true });
  const saved = async () => expect(page.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });

  try {
    const down = page.getByRole("button", { name: "下移" + name, exact: true });
    await pressWhenHydrated(down, "Enter");
    await expect(down).toBeFocused();
    await expect(headings.nth(1)).toHaveText(name);
    await page.getByRole("button", { name: `編輯${name}`, exact: true }).click();
    await title.fill("鍵盤排序測試");
    await saved();
    await page.reload();
    await expect(headings.nth(1)).toHaveText(name);
    await expect(title).toHaveValue("鍵盤排序測試");
  } finally {
    // 草稿不影響公開內容，捨棄即可還原
    await discardHomepageDraft(page);
  }
});

test("手機寬度下，必填欄位空白時不發布，由預覽切回編輯並移到該欄位", async ({ page }) => {
  await loginAsAdmin(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/appearance");
  const edit = page.getByRole("button", { name: "編輯最新文章", exact: true });
  const title = page.getByLabel("最新文章標題", { exact: true });
  const requests: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/publish")) requests.push(request.url()); });

  try {
    await waitForHydrated(edit);
    await page.getByLabel("顯示最新文章").check();
    await edit.click();
    await title.fill("");
    await expect(page.getByText("草稿已儲存")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "收合最新文章", exact: true }).click();
    await expect(title).toBeHidden();
    await page.getByRole("group", { name: "編輯或預覽" }).getByRole("button", { name: "預覽" }).click();

    await page.getByRole("button", { name: "發布", exact: true }).click();
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    expect(requests).toEqual([]);
  } finally {
    await discardHomepageDraft(page);
  }
});

test("首頁欄位的樣式不套進裁切視窗，縮放標籤、滑桿與倍率排在同一列", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const edit = page.getByRole("button", { name: "編輯主視覺", exact: true });
  await waitForHydrated(edit);
  await edit.click();
  const buffer = await sharp({ create: { width: 1200, height: 1200, channels: 3, background: "blue" } }).png().toBuffer();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("region", { name: "主視覺", exact: true }).getByRole("button", { name: "上傳封面" }).click();
  await (await chooser).setFiles({ name: "hero.png", mimeType: "image/png", buffer });

  // 不套用裁切，草稿內容不變
  const dialog = page.getByRole("dialog", { name: "裁切圖片" });
  const slider = dialog.locator('input[type="range"][aria-label="縮放"]');
  const boxes = await readBoxes({
    // has 的定位器從 label 往內找，不可帶對話框前綴
    label: dialog.locator("label").filter({ has: page.locator('input[type="range"][aria-label="縮放"]') }),
    slider,
    scale: dialog.getByText("1.00x", { exact: true }),
  });
  // 「縮放」文字在滑桿左側；換行時滑桿會貼齊標籤左緣
  expect(boxes.slider.x).toBeGreaterThan(boxes.label.x + 10);
  expect(Math.abs((boxes.slider.y + boxes.slider.height / 2) - (boxes.scale.y + boxes.scale.height / 2))).toBeLessThan(4);
});

test("展開下方區塊時，上方區塊收合後按鈕仍在畫面內", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  const first = page.getByRole("button", { name: "編輯主視覺", exact: true });
  await waitForHydrated(first);
  // Chromium 會自動穩住捲動位置；關閉後才驗證得到頁面自己的捲動
  await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
  await first.click();
  const last = page.getByRole("button", { name: "編輯生活靈感", exact: true });
  await last.click();
  await expect(page.getByLabel("主視覺標題", { exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "收合生活靈感", exact: true })).toBeInViewport();
});

test("點預覽畫面展開對應的區塊，頁首與頁尾移到開關；關閉搜尋入口後預覽隨之更新", async ({ page }) => {
  test.setTimeout(60_000);
  await loginAsAdmin(page);
  await page.goto("/admin/appearance");
  await discardHomepageDraft(page);
  await page.reload();
  await waitForHydrated(page.getByRole("button", { name: "編輯主視覺", exact: true }));
  const preview = page.frameLocator("iframe[title='草稿預覽']");

  try {
    // 有標題的主視覺一定會顯示，不受文章多寡影響
    await page.getByRole("button", { name: "編輯主視覺", exact: true }).click();
    await page.getByLabel("主視覺標題", { exact: true }).fill("點選測試");
    await page.getByLabel("顯示主視覺").check();
    await expect(preview.getByRole("heading", { name: "點選測試" })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "收合主視覺", exact: true }).click();

    await preview.getByRole("heading", { name: "點選測試" }).click();
    await expect(page.getByLabel("主視覺標題", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "收合主視覺", exact: true })).toBeFocused();

    await preview.getByRole("contentinfo").getByRole("link", { name: "隱私權說明" }).click();
    await expect(page.locator("#footer-switches")).toBeFocused();
    await preview.getByRole("link", { name: "搜尋", exact: true }).click();
    await expect(page.locator("#navigation-switches")).toBeFocused();
    await expect(page.locator("#navigation-switches")).toBeInViewport();

    await page.getByRole("checkbox", { name: "搜尋入口：顯示在頁首", exact: true }).uncheck();
    await expect(preview.getByRole("link", { name: "搜尋", exact: true })).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await discardHomepageDraft(page);
  }
});
