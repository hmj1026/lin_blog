import { assertPreviewedBody, sanitizePageBody } from "@/lib/content-pipeline/page-body";
import { sitePageSchema, type SitePageRecord } from "../domain/site-page";

/** 檢查結構與長度，並依內容模式消毒。未帶的欄位視為空白，`published` 視為未啟用。 */
export function parseCollaborationDraft(payload: unknown): SitePageRecord {
  const page = sitePageSchema.parse(payload);
  return { ...page, content: sanitizePageBody(page) };
}

/** 發布前的完整驗證；沒有必填欄位。 */
export function parsePublishableCollaboration(content: unknown): SitePageRecord {
  const page = parseCollaborationDraft(content);
  assertPreviewedBody((content as SitePageRecord).content, page.content);
  return page;
}
