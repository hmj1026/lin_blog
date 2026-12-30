/** 可在瀏覽器端使用的公開介面；不可匯入 Prisma 或模組組合根（index.ts）。 */
export { HOMEPAGE_LAYOUTS, isSiteLayout, SITE_LAYOUT_REGISTRY, SITE_LAYOUTS, type SiteLayout } from "./domain";
export {
  fillAddedFields, isBlankSection, PAGE_SWITCH_KEYS, pickPageSwitches, publicPageSwitches, requiresTitle, resolvePageSwitches, toRenderableHomepage,
} from "./domain/homepage";
export {
  HOME_SECTION_FIELDS, HOME_SECTION_LABELS, NAV_ITEM_PATHS,
  type Homepage, type HomeSection, type HomeSectionKey, type NavItemKey, type NavItemSetting, type PageSwitches,
} from "./domain/homepage";
