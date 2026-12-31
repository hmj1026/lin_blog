import { SiteLayout as LegacyLayout, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { changedFields, toSnapshot } from "@/modules/revisions/fields";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import { DEFAULT_SITE_SETTING_KEY } from "@/modules/site-settings/client";
import { DEFAULT_HOMEPAGE, PAGE_SWITCH_KEYS, pickPageSwitches, publicPageSwitches, type Homepage } from "../../domain/homepage";
import type { SiteAppearanceRepository } from "../../application/ports";
import { assertNewFeaturedCase } from "./assert-new-featured-case";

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

/** 儲存內容未經驗證，逐層確認型別。 */
function featuredCaseId(sections: unknown): string {
  if (!Array.isArray(sections)) return "";
  const id = sections.find((section) => section?.key === "cases")?.caseId;
  return typeof id === "string" ? id : "";
}

const SWITCH_SELECT = {
  showBlogLink: true, showAbout: true, showCases: true, showSearchEntry: true, showFooterSocial: true, showFooterNewsletter: true,
} as const satisfies Record<(typeof PAGE_SWITCH_KEYS)[number], true>;

/** 在呼叫端的交易內寫入公開的首頁設定與頁面開關，並保留寫入前的內容；回傳改變的欄位。 */
export async function writeHomepage(tx: Prisma.TransactionClient, homepage: Homepage, revision: RevisionContext) {
  const { sections, navItems } = homepage;
  let changed: string[] = [];
  let before: object | undefined;
  await withRevision(tx, { resource: "homepage", id: SINGLETON_ID, ...revision }, async () => {
    const row = await tx.siteAppearance.findUnique({ where: { key: KEY }, select: { homeSections: true, navItems: true } });
    const settings = await tx.siteSetting.findUnique({ where: { key: DEFAULT_SITE_SETTING_KEY }, select: SWITCH_SELECT });
    const current = {
      ...publicPageSwitches(settings),
      sections: row?.homeSections ?? DEFAULT_HOMEPAGE.sections, navItems: row?.navItems ?? DEFAULT_HOMEPAGE.navItems,
    };
    before ??= current;
    return current;
  }, async () => {
    await lockMediaReferencesShared(tx);
    await assertReferencedMediaUsable(tx, sections.flatMap((section) => [
      section.image, ...section.coverOverrides.map((cover) => cover.image),
    ]));
    await assertNewFeaturedCase(tx, featuredCaseId(sections), featuredCaseId((before as { sections?: unknown } | undefined)?.sections));
    const data = { homeSections: sections, navItems };
    await tx.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
    const switches = pickPageSwitches(homepage);
    if (Object.keys(switches).length > 0) {
      const where = { key: DEFAULT_SITE_SETTING_KEY };
      await tx.siteSetting.upsert({ where, create: { ...where, ...switches }, update: switches });
    }
    // 以這次寫入的欄位為準比較：舊草稿沒有的開關不算變化
    changed = changedFields("homepage", toSnapshot("homepage", homepage), toSnapshot("homepage", before!));
  });
  return changed;
}
