import type { Prisma } from "@prisma/client";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { changedFields, toSnapshot } from "@/modules/revisions/fields";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import type { AboutDraft } from "../../application/about-draft";
import { DEFAULT_SITE_SETTING_KEY as KEY } from "../../domain";

/** 在呼叫端的交易內寫入公開的「關於我」，並保留寫入前的內容；回傳改變的欄位。 */
export async function writeAbout(tx: Prisma.TransactionClient, content: AboutDraft, revision: RevisionContext) {
  // 尚無站點設定時先建立，發布前的空白內容才會進入變更紀錄
  await tx.siteSetting.upsert({ where: { key: KEY }, create: { key: KEY }, update: {} });
  let changed: string[] = [];
  await withRevision(tx, { resource: "about", id: SINGLETON_ID, ...revision }, () => (
    tx.siteSetting.findUnique({ where: { key: KEY } })
  ), async () => {
    await lockMediaReferencesShared(tx);
    await assertReferencedMediaUsable(tx, [content.aboutContent, content.aboutPortrait]);
    const before = await tx.siteSetting.findUniqueOrThrow({ where: { key: KEY } });
    await tx.siteSetting.update({ where: { key: KEY }, data: content });
    // 以這次寫入的欄位為準比較：舊草稿沒有的欄位不算變化
    changed = changedFields("about", toSnapshot("about", content), toSnapshot("about", before));
  });
  return changed;
}
