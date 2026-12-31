/** 可在瀏覽器端使用的公開介面；不可匯入 Prisma 或模組組合根（index.ts）。 */
export { HOMEPAGE_LAYOUTS, isSiteLayout, SITE_LAYOUT_REGISTRY, SITE_LAYOUTS, type SiteLayout } from "./domain";
export {
  ARRANGEMENT_DECLARATIONS, LAYOUT_BLOCK_LABELS, LAYOUT_DRAFT_KEYS, LAYOUT_OPTION_LABELS, PALETTE_LABELS, placementLabel, PLACEMENTS,
  SECTION_EXTRA_LABELS, isPlacementKey, type ArrangedLayout, type LayoutBlockKey,
} from "./domain/declarations";
export { isSafeHref } from "./domain/copy-fields";
export {
  blankMissingLayoutKeys, changedKeys, defaultArrangement, KEYED_LAYOUT_FIELDS, mergeLayoutContent, omitUnchangedLayoutKeys,
} from "./domain/layout-content";
export type { LayoutArrangement, Placement, SectionExtras } from "./domain/layout-content";
export { suggestV9Homepage } from "./domain/v9-initial";
export {
  applyV9Switches, describeDraftChanges, fillAddedFields, isBlankSection, PAGE_SWITCH_KEYS, pickPageSwitches, publicPageSwitches, requiresTitle,
  resolvePageSwitches, toRenderableHomepage,
} from "./domain/homepage";
export {
  HOME_SECTION_FIELDS, HOME_SECTION_LABELS, NAV_ITEM_PATHS,
  type Homepage, type HomeSection, type HomeSectionKey, type NavItemKey, type NavItemSetting, type PageSwitches,
} from "./domain/homepage";
