import { prisma } from "@/lib/db";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { SINGLETON_ID, withRevision } from "@/modules/revisions/record";
import { DEFAULT_HOMEPAGE } from "../../domain/homepage";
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

  async saveHomepage({ sections, navItems }, revision) {
    await prisma.$transaction((tx) => withRevision(tx, { resource: "homepage", id: SINGLETON_ID, ...revision }, async () => {
      const row = await tx.siteAppearance.findUnique({ where: { key: KEY }, select: { homeSections: true, navItems: true } });
      return { sections: row?.homeSections ?? DEFAULT_HOMEPAGE.sections, navItems: row?.navItems ?? DEFAULT_HOMEPAGE.navItems };
    }, async () => {
      await lockMediaReferencesShared(tx);
      await assertReferencedMediaUsable(tx, sections.map((section) => section.image));
      const data = { homeSections: sections, navItems };
      await tx.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
    }));
  },
};
