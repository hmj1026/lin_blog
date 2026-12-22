import { prisma } from "@/lib/db";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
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

  async getHomepage() {
    const row = await prisma.siteAppearance.findUnique({ where: { key: KEY }, select: { homeSections: true, navItems: true } });
    return row && { sections: row.homeSections, navItems: row.navItems };
  },

  async saveHomepage({ sections, navItems }) {
    await prisma.$transaction(async (tx) => {
      await lockMediaReferencesShared(tx);
      await assertReferencedMediaUsable(tx, sections.map((section) => section.image));
      const data = { homeSections: sections, navItems };
      await tx.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
    });
  },
};
