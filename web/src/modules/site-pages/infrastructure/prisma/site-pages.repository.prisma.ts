import { prisma } from "@/lib/db";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import type { SitePagesRepository } from "../../application/ports";

export const sitePagesRepositoryPrisma: SitePagesRepository = {
  get(key) {
    return prisma.sitePage.findUnique({ where: { key } });
  },
  save(key, data) {
    return prisma.$transaction(async (tx) => {
      await lockMediaReferencesShared(tx);
      await assertReferencedMediaUsable(tx, [data.content]);
      return tx.sitePage.upsert({ where: { key }, create: { key, ...data }, update: data });
    });
  },
};
