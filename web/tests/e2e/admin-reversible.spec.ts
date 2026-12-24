import { expect, test } from "@playwright/test";
import { gotoSettled } from "./helpers/streaming";

test("修改首頁設定後可從變更紀錄還原", async ({ page }) => {
  await gotoSettled(page, "/admin/appearance");
  const headings = page.locator("section[aria-label] > div > h3");
  await expect(headings).toHaveCount(6);
  const title = page.getByLabel(`${await headings.first().innerText()}標題`, { exact: true });
  const original = await title.inputValue();
  const changed = `還原測試 ${Date.now()}`;
  await title.fill(changed);
  await page.getByRole("button", { name: "儲存首頁設定" }).click();
  await expect(page.getByText("已儲存首頁設定")).toBeVisible();

  // 還原就是這個測試的清理步驟，不另外改回原值
  await page.getByRole("button", { name: "首頁設定 變更紀錄" }).click();
  const history = page.getByRole("dialog", { name: "首頁設定 變更紀錄" });
  await history.getByRole("button", { name: /^檢視/ }).first().click();
  await expect(history.getByText(changed)).toBeVisible();
  await history.getByRole("button", { name: "還原成這個內容" }).click();
  await page.getByRole("button", { name: "確認還原" }).click();
  await expect(history.getByRole("status")).toContainText("已還原");
  await history.getByRole("button", { name: "重新載入頁面" }).click();
  await expect(title).toHaveValue(original);
});

test("合併分類後可在垃圾桶撤銷，文章回到原分類", async ({ page }) => {
  const key = Date.now();
  const source = { name: `來源分類${key}`, slug: `undo-source-${key}` };
  const target = { name: `目標分類${key}`, slug: `undo-target-${key}` };
  const cleanup: string[] = [];
  const create = async (path: string, data: object): Promise<string> => {
    const response = await page.request.post(path, { data });
    expect(response.ok()).toBeTruthy();
    const { id } = (await response.json()).data;
    cleanup.unshift(`${path}/${id}`);
    return id;
  };

  try {
    const category = { purpose: "PROFESSIONAL", showInNav: false, navOrder: 0 };
    const sourceId = await create("/api/categories", { ...category, ...source });
    await create("/api/categories", { ...category, ...target });
    await create("/api/posts", {
      title: `合併撤銷${key}`, slug: `undo-merge-${key}`, status: "DRAFT", content: "<p>內文</p>", excerpt: "摘要",
      allowRawHtml: false, categoryIds: [sourceId], tagIds: [],
    });

    const row = (name: string) => page.getByRole("row").filter({ has: page.getByLabel(`${name} 名稱`, { exact: true }) });
    await gotoSettled(page, "/admin/categories");
    await page.getByLabel(`${source.name} 合併目標`).selectOption({ label: target.name });
    await page.getByRole("button", { name: `合併 ${source.name}`, exact: true }).click();
    await page.getByRole("button", { name: "確認合併" }).click();
    await expect(page.getByText("已合併 1 篇文章關聯")).toBeVisible();

    // 重新載入後仍可撤銷，表示入口來自已保存的合併紀錄
    await gotoSettled(page, "/admin/categories");
    await expect(row(target.name)).toContainText("1 篇文章");
    await page.getByRole("button", { name: "垃圾桶" }).click();
    await expect(row(source.name)).toContainText(`已合併至「${target.name}」`);
    await page.getByRole("button", { name: `撤銷合併 ${source.name}` }).click();
    await page.getByRole("button", { name: "確認撤銷" }).click();
    await expect(page.getByText(/已撤銷合併，搬回 1 篇文章/)).toBeVisible();

    await gotoSettled(page, "/admin/categories");
    await expect(row(source.name)).toContainText("1 篇文章");
    await expect(row(target.name)).toContainText("0 篇文章");
  } finally {
    for (const path of cleanup) await page.request.delete(path);
  }
});
