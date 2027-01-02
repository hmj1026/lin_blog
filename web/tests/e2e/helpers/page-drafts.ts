import { expect, type APIResponse, type Page } from "@playwright/test";
import type { DraftPage } from "../../../src/modules/page-drafts/domain";
import { createPrismaClient } from "../../../src/lib/prisma-client";
import { sitePageSchema } from "../../../src/modules/site-pages/schema";
import { SAME_ORIGIN } from "./auth";
import { loadDatabaseUrl } from "./db";

const REVISIONS = "/api/revisions/homepage/default";
const draftUrl = (name: DraftPage) => `/api/page-drafts/${name}`;

async function data<T>(response: APIResponse, action: string): Promise<T> {
  expect(response.ok(), `${action}失敗：${response.status()}`).toBeTruthy();
  return (await response.json()).data as T;
}

const readDraft = async (page: Page, name: DraftPage) =>
  data<{ revision: number } | null>(await page.request.get(draftUrl(name)), "讀取草稿");
const readRevisions = async (page: Page) => data<Array<{ id: number }>>(await page.request.get(REVISIONS), "讀取變更紀錄");

export async function publishDraft(page: Page, name: DraftPage) {
  const { revision } = (await readDraft(page, name))!;
  await data(await page.request.post(`${draftUrl(name)}/publish`, { data: { revision }, headers: SAME_ORIGIN }), "發布草稿");
}

/** 捨棄草稿，清掉本次或先前中斷的執行所留下的內容。 */
export async function discardPageDraft(page: Page, name: DraftPage): Promise<void> {
  const draft = await readDraft(page, name);
  if (!draft) return;
  await data(await page.request.delete(draftUrl(name), { data: { revision: draft.revision }, headers: SAME_ORIGIN }), "捨棄草稿");
}

/** 只存草稿，不改公開內容。 */
export async function savePageDraft(page: Page, name: DraftPage, content: object): Promise<void> {
  const revision = (await readDraft(page, name))?.revision ?? 0;
  await data(await page.request.put(draftUrl(name), { data: { content, revision }, headers: SAME_ORIGIN }), "儲存草稿");
}

/** 不經編輯畫面，直接以草稿流程公開指定的內容；殘留的草稿會先捨棄。 */
export async function publishPage(page: Page, name: DraftPage, content: object): Promise<void> {
  await discardPageDraft(page, name);
  await savePageDraft(page, name, content);
  await publishDraft(page, name);
}

/** 目前公開的合作邀約；測試開始前記下，供結束時還原。 */
export async function readCollaboration() {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const row = await prisma.sitePage.findUnique({ where: { key: "collaboration" } }).finally(() => prisma.$disconnect());
  return sitePageSchema.parse(row ?? {});
}

/** 捨棄首頁草稿。 */
export const discardHomepageDraft = (page: Page) => discardPageDraft(page, "homepage");

/** 目前最新的首頁變更紀錄編號；測試開始前記下，供結束時還原。 */
export async function latestHomepageRevision(page: Page): Promise<number> {
  return Math.max(0, ...(await readRevisions(page)).map(({ id }) => id));
}

/** 把公開首頁還原成 since 之後第一次發布前的內容；期間沒有發布過就只捨棄草稿。 */
export async function restorePublicHomepage(page: Page, since: number): Promise<void> {
  await discardHomepageDraft(page);
  const newer = (await readRevisions(page)).map(({ id }) => id).filter((id) => id > since);
  if (newer.length === 0) return;
  await data(await page.request.post(`${REVISIONS}/${Math.min(...newer)}`, { data: { draftRevision: 0 }, headers: SAME_ORIGIN }), "還原首頁");
  await publishDraft(page, "homepage");
}
