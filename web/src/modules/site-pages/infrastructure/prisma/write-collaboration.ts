import type { Prisma } from "@prisma/client";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { changedFields, toSnapshot } from "@/modules/revisions/fields";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import { sitePageSchema, type SitePageRecord } from "../../domain/site-page";

/** 在呼叫端的交易內寫入公開的合作邀約，並保留寫入前的內容；回傳改變的欄位。 */
export async function writeCollaboration(tx: Prisma.TransactionClient, content: SitePageRecord, revision: RevisionContext) {
  const key = "collaboration";
  // 尚未儲存過時以預設內容作為變更前的內容，第一次發布也能還原
  const read = async () => await tx.sitePage.findUnique({ where: { key } }) ?? sitePageSchema.parse({});
  return withRevision(tx, { resource: key, id: SINGLETON_ID, ...revision }, read, async () => {
    await lockMediaReferencesShared(tx);
    await assertReferencedMediaUsable(tx, [content.content]);
    const before = await read();
    await tx.sitePage.upsert({ where: { key }, create: { key, ...content }, update: content });
    return changedFields(key, toSnapshot(key, content), toSnapshot(key, before));
  });
}
