import { SiteLayout as LegacyLayout, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { changedFields, toSnapshot } from "@/modules/revisions";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import { DEFAULT_HOMEPAGE, type Homepage } from "../../domain/homepage";
import type { SiteAppearanceRepository } from "../../application/ports";

const KEY = "default";

export const siteAppearanceRepositoryPrisma: SiteAppearanceRepository = {
  async getLayout() {
    const row = await prisma.siteAppearance.findUnique({ where: { key: KEY }, select: { layoutKey: true } });
    return row?.layoutKey ?? null;
  },

  async setLayout(layoutKey) {
    const layout = Object.values(LegacyLayout).find((value) => value === layoutKey) ?? "CLASSIC";
    await prisma.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, layoutKey, layout }, update: { layoutKey, layout } });
  },

  async getHomepage() {
    const row = await prisma.siteAppearance.findUnique({ where: { key: KEY }, select: { homeSections: true, navItems: true } });
    return row && { sections: row.homeSections, navItems: row.navItems };
  },

  async saveHomepage(homepage, revision) {
    await prisma.$transaction(async (tx) => { await writeHomepage(tx, homepage, revision); });
  },
};

/** 在呼叫端的交易內寫入公開的首頁設定，並保留寫入前的內容；回傳改變的欄位。 */
export async function writeHomepage(tx: Prisma.TransactionClient, { sections, navItems }: Homepage, revision: RevisionContext) {
  let changed: string[] = [];
  let before: object | undefined;
  await withRevision(tx, { resource: "homepage", id: SINGLETON_ID, ...revision }, async () => {
    const row = await tx.siteAppearance.findUnique({ where: { key: KEY }, select: { homeSections: true, navItems: true } });
    const current = { sections: row?.homeSections ?? DEFAULT_HOMEPAGE.sections, navItems: row?.navItems ?? DEFAULT_HOMEPAGE.navItems };
    before ??= current;
    return current;
  }, async () => {
    await lockMediaReferencesShared(tx);
    await assertReferencedMediaUsable(tx, sections.flatMap((section) => [
      section.image, ...section.coverOverrides.map((cover) => cover.image),
    ]));
    const data = { homeSections: sections, navItems };
    await tx.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
    changed = changedFields("homepage", toSnapshot("homepage", before!), { sections, navItems });
  });
  return changed;
}
