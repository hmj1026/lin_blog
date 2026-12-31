import type { Prisma } from "@prisma/client";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { changedFields, toSnapshot } from "@/modules/revisions/fields";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import { assertNewFeaturedCase } from "@/modules/site-appearance/draft";
import { keepPublishedServices, servicesPageSchema, type ServicesPage } from "../../domain/services-page";
import { SERVICES_KEY, readServicesPage, toServicesRow } from "./services-page.record";

/** 在呼叫端的交易內寫入公開的服務項目頁，並保留寫入前的內容；回傳改變的欄位。 */
export async function writeServices(tx: Prisma.TransactionClient, content: ServicesPage, revision: RevisionContext) {
  // 尚未發布過時以空白頁作為變更前的內容，第一次發布也能還原
  const read = async () => await readServicesPage(tx) ?? servicesPageSchema.parse({});
  return withRevision(tx, { resource: SERVICES_KEY, id: SINGLETON_ID, ...revision }, read, async () => {
    await lockMediaReferencesShared(tx);
    await assertReferencedMediaUsable(tx, [content.ogImage]);
    const before = await read();
    await assertNewFeaturedCase(tx, content.caseId, before.caseId);
    // 補回服務後可能超過數量上限；寫入前再檢查一次，否則公開頁會讀不出來
    const next = servicesPageSchema.parse(keepPublishedServices(content, before));
    const row = toServicesRow(next);
    await tx.sitePage.upsert({ where: { key: SERVICES_KEY }, create: { key: SERVICES_KEY, ...row }, update: row });
    return changedFields(SERVICES_KEY, toSnapshot(SERVICES_KEY, next), toSnapshot(SERVICES_KEY, before));
  });
}
