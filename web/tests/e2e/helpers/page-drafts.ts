import { expect, type Page } from "@playwright/test";

/** 捨棄首頁草稿，清掉本次或先前中斷的執行所留下的內容。 */
export async function discardHomepageDraft(page: Page): Promise<void> {
  const url = "/api/page-drafts/homepage";
  const draft = (await (await page.request.get(url)).json()).data;
  if (!draft) return;
  // 修改型 API 要求同源；page.request 不會自動帶 Origin
  const headers = { origin: new URL(page.url()).origin };
  const response = await page.request.delete(url, { data: { revision: draft.revision }, headers });
  expect(response.ok(), `捨棄草稿失敗：${response.status()}`).toBeTruthy();
}
