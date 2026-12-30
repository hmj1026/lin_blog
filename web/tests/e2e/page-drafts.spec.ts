import { expect, test, type Page } from "@playwright/test";
import { discardHomepageDraft, latestHomepageRevision, restorePublicHomepage } from "./helpers/page-drafts";
import { waitForHydrated } from "./helpers/hydration";
import { gotoSettled } from "./helpers/streaming";

// 兩則測試改同一份首頁草稿與公開內容，依序執行
test.describe.configure({ mode: "serial" });

const AUTOSAVE = { timeout: 15_000 };

/** 開啟首頁編輯器，回傳主視覺的標題欄：有標題的主視覺一定會顯示，不受文章多寡影響。 */
async function openEditor(page: Page) {
  await gotoSettled(page, "/admin/appearance");
  const title = page.getByLabel("主視覺標題", { exact: true });
  const edit = page.getByRole("button", { name: "編輯主視覺", exact: true });
  await waitForHydrated(edit);
  await edit.click();
  await expect(title).toBeVisible();
  return title;
}

/** 先清掉遺留的草稿，再以沒有草稿的狀態開啟。 */
async function openCleanEditor(page: Page) {
  await openEditor(page);
  await discardHomepageDraft(page);
  return openEditor(page);
}

/** 編輯、確認草稿不外洩、預覽、發布，再經變更紀錄還原並發布。 */
async function editPreviewPublishRestore(page: Page, visitor: Page) {
  const marker = `草稿驗證 ${Date.now()}`;
  const title = page.getByLabel("主視覺標題", { exact: true });
  const before = await title.inputValue();
  const preview = page.frameLocator("iframe[title='草稿預覽']");

  await title.fill(marker);
  await page.getByLabel("顯示主視覺").check();
  await expect(page.getByText("草稿已儲存")).toBeVisible(AUTOSAVE);
  await expect(page.getByText("有未發布的變更")).toBeVisible();
  await expect(preview.getByRole("heading", { name: marker })).toBeVisible(AUTOSAVE);

  // 訪客看不到草稿，也打不開預覽
  await visitor.goto("/");
  await expect(visitor.getByText(marker)).toHaveCount(0);
  await visitor.goto("/admin/preview/homepage");
  await expect(visitor).toHaveURL(/\/login/);
  await expect(visitor.getByText(marker)).toHaveCount(0);

  // 預覽頁不可快取、不含後台側欄，連結不離開目前頁面
  const response = await page.request.get("/admin/preview/homepage?layout=EDITORIAL");
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.text()).toContain(marker);
  await expect(preview.getByRole("navigation", { name: "後台功能" })).toHaveCount(0);
  await preview.getByRole("link", { name: "搜尋", exact: true }).click();
  await expect(preview.getByRole("heading", { name: marker })).toBeVisible();

  await page.getByRole("button", { name: "手機" }).click();
  await expect(page.locator("iframe[title='草稿預覽']")).toHaveCSS("width", "390px");

  await page.reload();
  await expect(title).toHaveValue(marker);
  await page.getByRole("button", { name: "發布", exact: true }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible(AUTOSAVE);
  await expect(page.getByText("有未發布的變更")).toHaveCount(0);

  // 還原：放進草稿，發布後才回到原內容
  await page.getByRole("button", { name: "首頁設定 變更紀錄" }).click();
  const history = page.getByRole("dialog", { name: "首頁設定 變更紀錄" });
  await history.getByRole("button", { name: /^檢視/ }).first().click();
  await expect(history.getByText(marker)).toBeVisible();
  await history.getByRole("button", { name: "還原成這個內容" }).click();
  await page.getByRole("button", { name: "確認還原" }).click();
  await expect(history.getByRole("status")).toContainText("已放進草稿");
  await history.getByRole("button", { name: "重新載入頁面" }).click();
  await expect(title).toHaveValue(before);
  await expect(page.getByText("有未發布的變更")).toBeVisible();
  await page.getByRole("button", { name: "發布", exact: true }).click();
  await expect(page.getByText("已發布", { exact: true })).toBeVisible(AUTOSAVE);
}

test("首頁草稿：編輯、預覽、發布、還原", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const visitor = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  await openCleanEditor(page);
  const since = await latestHomepageRevision(page);
  try {
    await editPreviewPublishRestore(page, visitor);
  } finally {
    // 中途失敗時，已發布的測試內容不可留在公開首頁
    await visitor.context().close();
    await restorePublicHomepage(page, since);
  }
});

test("捨棄草稿回到公開內容", async ({ page }) => {
  test.setTimeout(90_000);
  const title = await openCleanEditor(page);
  const before = await title.inputValue();

  await title.fill(`捨棄驗證 ${Date.now()}`);
  await expect(page.getByText("草稿已儲存")).toBeVisible(AUTOSAVE);
  await page.getByRole("button", { name: "捨棄草稿" }).click();
  const dialog = page.getByRole("dialog", { name: "捨棄草稿" });
  await expect(dialog).toContainText("無法復原");
  await dialog.getByRole("button", { name: "確認捨棄" }).click();

  await expect(page.getByText("沒有未發布的變更")).toBeVisible(AUTOSAVE);
  await expect(title).toHaveValue(before);
});
