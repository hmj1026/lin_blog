import type { Prisma } from "@prisma/client";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import type { AboutDraft } from "../../application/about-draft";
import { DEFAULT_SITE_SETTING_KEY as KEY } from "../../domain";

/** 在呼叫端的交易內寫入公開的「關於我」，並保留寫入前的內容。 */
export async function writeAbout(tx: Prisma.TransactionClient, content: AboutDraft, revision: RevisionContext) {
  // 尚無站點設定時先建立，發布前的空白內容才會進入變更紀錄
  await tx.siteSetting.upsert({ where: { key: KEY }, create: { key: KEY }, update: {} });
  await withRevision(tx, { resource: "about", id: SINGLETON_ID, ...revision }, () => (
    tx.siteSetting.findUnique({ where: { key: KEY } })
  ), async () => {
    await lockMediaReferencesShared(tx);
    await assertReferencedMediaUsable(tx, [content.aboutContent]);
    await tx.siteSetting.update({ where: { key: KEY }, data: content });
  });
}
