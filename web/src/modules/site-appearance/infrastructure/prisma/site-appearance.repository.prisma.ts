import { SiteLayout as LegacyLayout, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { ApiException } from "@/lib/errors";
import { assertReferencedMediaUsable, DeletedMediaReferenceError, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { changedFields, toSnapshot } from "@/modules/revisions/fields";
import { SINGLETON_ID, withRevision, type RevisionContext } from "@/modules/revisions/record";
import { DEFAULT_SITE_SETTING_KEY } from "@/modules/site-settings/client";
import { placementLabel } from "../../domain/declarations";
import {
  assertPublishableMerge, DEFAULT_HOMEPAGE, PAGE_SWITCH_KEYS, pickPageSwitches, PUBLIC_PROBLEM_HINT, publicPageSwitches,
  type Homepage,
} from "../../domain/homepage";
import type { SiteAppearanceRepository } from "../../application/ports";
import type { AppearanceProblem } from "../../application/use-cases";
import type { SiteLayout } from "../../domain";
import {
  changedKeys, KEYED_LAYOUT_FIELDS, layoutColumns, mergeLayoutContent, readLayoutContent, resolveSelectedLayout,
} from "../../domain/layout-content";
import { assertNewFeaturedCase } from "./assert-new-featured-case";

const KEY = "default";

const LAYOUT_CONTENT_SELECT = { arrangements: true, sectionExtras: true, placements: true } as const;

/** 只寫舊版映像認得的值到 `layoutKey` 與僅供退版的 `layout`。 */
function layoutData(layout: string, currentLayoutKey: string | null | undefined) {
  const { layoutKey, selection } = layoutColumns(layout, currentLayoutKey);
  // 舊欄位的 enum 沒有較晚的版型，無法表示時寫 CLASSIC
  const layoutColumn = Object.values(LegacyLayout).find((value) => value === layoutKey) ?? "CLASSIC";
  return { layoutKey, layout: layoutColumn, layoutSelection: selection };
}

export const siteAppearanceRepositoryPrisma: SiteAppearanceRepository = {
  async getLayout() {
    const row = await prisma.siteAppearance.findUnique({ where: { key: KEY }, select: { layoutKey: true, layoutSelection: true } });
    return row && { layoutKey: row.layoutKey, selection: row.layoutSelection };
  },

  getLayoutContent() {
    return prisma.siteAppearance.findUnique({ where: { key: KEY }, select: LAYOUT_CONTENT_SELECT });
  },

  async getHomepage() {
    const row = await prisma.siteAppearance.findUnique({ where: { key: KEY }, select: { homeSections: true, navItems: true } });
    return row && { sections: row.homeSections, navItems: row.navItems };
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

/** 變更紀錄保存的公開內容，以及寫入版型欄位需要的 `layoutKey`。 */
async function readPublicHomepage(tx: Prisma.TransactionClient) {
  const report = (problem: AppearanceProblem) => logger.error("appearance.stored_value_invalid", problem);
  const row = await tx.siteAppearance.findUnique({
    where: { key: KEY },
    select: { homeSections: true, navItems: true, layoutKey: true, layoutSelection: true, ...LAYOUT_CONTENT_SELECT },
  });
  const settings = await tx.siteSetting.findUnique({ where: { key: DEFAULT_SITE_SETTING_KEY }, select: SWITCH_SELECT });
  const layout: SiteLayout = resolveSelectedLayout(
    row ? { layoutKey: row.layoutKey, selection: row.layoutSelection } : { layoutKey: "CLASSIC" }, report,
  );
  return {
    layoutKey: row?.layoutKey,
    content: {
      ...publicPageSwitches(settings),
      sections: row?.homeSections ?? DEFAULT_HOMEPAGE.sections, navItems: row?.navItems ?? DEFAULT_HOMEPAGE.navItems,
      layout,
      ...readLayoutContent(row, report),
    },
  };
}
type PublicHomepage = Awaited<ReturnType<typeof readPublicHomepage>>;

/** 版面圖片引用了已刪除的媒體時，指出是哪個位置；`own` 是草稿自己帶的圖片位置。 */
async function assertPlacementMedia(tx: Prisma.TransactionClient, placements: Homepage["placements"], own: object) {
  for (const [key, { image }] of Object.entries(placements ?? {})) {
    try {
      await assertReferencedMediaUsable(tx, [image]);
    } catch (error) {
      if (!(error instanceof DeletedMediaReferenceError)) throw error;
      const hint = Object.hasOwn(own, key) ? "" : PUBLIC_PROBLEM_HINT;
      throw new ApiException(`版面圖片「${placementLabel(key)}」圖片：已被刪除，請重新選圖或移除${hint}`, 409, error.code);
    }
  }
}

/**
 * 在呼叫端的交易內寫入公開的首頁設定、頁面開關與版型內容，並保留寫入前的內容；
 * 回傳改變的欄位，版型有改時另回傳前後版型。沒有帶的版型欄位維持公開的值；
 * 版型物件裡沒有帶的鍵也以交易內讀到的公開值併入。
 */
export async function writeHomepage(tx: Prisma.TransactionClient, draft: Homepage, revision: RevisionContext) {
  const { sections, navItems, layout } = draft;
  let changedList: string[] = [];
  let before: PublicHomepage["content"] | undefined;
  let layoutKey: string | undefined;
  let placementKeys: string[] = [];
  await withRevision(tx, { resource: "homepage", id: SINGLETON_ID, ...revision }, async () => {
    const current = await readPublicHomepage(tx);
    before ??= current.content;
    layoutKey ??= current.layoutKey;
    return current.content;
  }, async () => {
    await lockMediaReferencesShared(tx);
    // 草稿沒有的欄位維持 undefined（不寫入）；有的欄位把公開值的其他鍵併進來
    const merged: Homepage = mergeLayoutContent(before as Partial<Homepage>, draft);
    const written = Object.fromEntries(KEYED_LAYOUT_FIELDS.map((field) => [field, draft[field] && merged[field]]));
    assertPublishableMerge(draft, merged);
    await assertReferencedMediaUsable(tx, sections.flatMap((section) => [
      section.image, ...section.coverOverrides.map((cover) => cover.image),
    ]));
    if (draft.placements) await assertPlacementMedia(tx, merged.placements, draft.placements);
    await assertNewFeaturedCase(tx, featuredCaseId(sections), featuredCaseId(before?.sections));
    // 草稿帶有版型就更新選用紀錄：舊映像改過 layoutKey 後，紀錄可能與目前版型相同但已過期
    const data = { homeSections: sections, navItems, ...written, ...(layout && layoutData(layout, layoutKey)) };
    await tx.siteAppearance.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
    const switches = pickPageSwitches(draft);
    if (Object.keys(switches).length > 0) {
      const where = { key: DEFAULT_SITE_SETTING_KEY };
      await tx.siteSetting.upsert({ where, create: { ...where, ...switches }, update: switches });
    }
    // 以這次寫入的欄位為準比較：舊草稿沒有的開關不算變化
    const after = { ...draft, ...Object.fromEntries(Object.entries(written).filter(([, value]) => value)) };
    changedList = changedFields("homepage", toSnapshot("homepage", after), toSnapshot("homepage", before!));
    if (changedList.includes("placements")) placementKeys = changedKeys(before!.placements, merged.placements);
  });
  const from = before!.layout;
  return { changedFields: changedList, ...(placementKeys.length > 0 && { placementKeys }), ...(layout && layout !== from && { layoutChange: { from, to: layout } }) };
}
