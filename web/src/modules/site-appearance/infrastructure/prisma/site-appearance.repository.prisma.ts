import { prisma } from "@/lib/db";
import type { SiteAppearanceRepository } from "../../application/ports";

const KEY = "default";

export const siteAppearanceRepositoryPrisma: SiteAppearanceRepository = {
  async getLayout() {
    const row = await prisma.siteAppearance.findUnique({ where: { key: KEY }, select: { layout: true } });
    return row?.layout ?? null;
  },

  async setLayout(layout) {
    await prisma.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, layout }, update: { layout } });
  },
};
