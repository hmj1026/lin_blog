import { prisma } from "@/lib/db";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { SINGLETON_ID, withRevision } from "@/modules/revisions/record";
import { sitePageSchema } from "../../domain/site-page";
import type { SitePagesRepository } from "../../application/ports";

export const sitePagesRepositoryPrisma: SitePagesRepository = {
  get(key) {
    return prisma.sitePage.findUnique({ where: { key } });
  },
  save(key, data, revision) {
    // 尚未儲存過時以預設內容作為變更前的內容，第一次儲存也能還原
    return prisma.$transaction((tx) => withRevision(tx, { resource: "collaboration", id: SINGLETON_ID, ...revision }, async () => (
      await tx.sitePage.findUnique({ where: { key } }) ?? sitePageSchema.parse({})
    ), async () => {
      await lockMediaReferencesShared(tx);
      await assertReferencedMediaUsable(tx, [data.content]);
      return tx.sitePage.upsert({ where: { key }, create: { key, ...data }, update: data });
    }));
  },
};
