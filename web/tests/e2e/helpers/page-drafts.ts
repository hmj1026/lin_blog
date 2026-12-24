import { expect, type APIResponse, type Page } from "@playwright/test";

const DRAFT = "/api/page-drafts/homepage";
const REVISIONS = "/api/revisions/homepage/default";

/** 修改型 API 要求同源；page.request 不會自動帶 Origin。 */
const sameOrigin = (page: Page) => ({ origin: new URL(page.url()).origin });

async function data<T>(response: APIResponse, action: string): Promise<T> {
  expect(response.ok(), `${action}失敗：${response.status()}`).toBeTruthy();
  return (await response.json()).data as T;
}

const readDraft = async (page: Page) => data<{ revision: number } | null>(await page.request.get(DRAFT), "讀取草稿");
const readRevisions = async (page: Page) => data<Array<{ id: number }>>(await page.request.get(REVISIONS), "讀取變更紀錄");

/** 捨棄首頁草稿，清掉本次或先前中斷的執行所留下的內容。 */
export async function discardHomepageDraft(page: Page): Promise<void> {
  const draft = await readDraft(page);
  if (!draft) return;
  const response = await page.request.delete(DRAFT, { data: { revision: draft.revision }, headers: sameOrigin(page) });
  await data(response, "捨棄草稿");
}

/** 目前最新的首頁變更紀錄編號；測試開始前記下，供結束時還原。 */
export async function latestHomepageRevision(page: Page): Promise<number> {
  return Math.max(0, ...(await readRevisions(page)).map(({ id }) => id));
}

/** 把公開首頁還原成 since 之後第一次發布前的內容；期間沒有發布過就只捨棄草稿。 */
export async function restorePublicHomepage(page: Page, since: number): Promise<void> {
  await discardHomepageDraft(page);
  const newer = (await readRevisions(page)).map(({ id }) => id).filter((id) => id > since);
  if (newer.length === 0) return;
  const headers = sameOrigin(page);
  await data(await page.request.post(`${REVISIONS}/${Math.min(...newer)}`, { data: { draftRevision: 0 }, headers }), "還原首頁");
  const { revision } = (await readDraft(page))!;
  await data(await page.request.post(`${DRAFT}/publish`, { data: { revision }, headers }), "發布還原內容");
}
