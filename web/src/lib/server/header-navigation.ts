import "server-only";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { getPublishedPages } from "@/lib/server/published-pages";
import { siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { NAV_ITEM_PATHS, type Homepage } from "@/modules/site-appearance/client";

/**
 * 使用共用首頁設定的版型的頁首資料。輸出會進共用快取：不讀取登入狀態，讀取失敗直接拋錯。
 * homepage 只由草稿預覽傳入。
 */
export async function getHeaderNavigation(homepage?: Homepage) {
  const [settings, { navItems }, pages] = await Promise.all([
    siteSettingsQueries.getDefault(),
    homepage ?? siteAppearanceQueries.getHomepage(),
    getPublishedPages(),
  ]);
  const visible = navItems.filter(({ key, enabled }) => pages[key] && (enabled || key === "blog" || key === "about"));

  return {
    siteName: siteDisplayName(settings?.siteName),
    brandLogo: settings?.brandLogo,
    navItems: visible.map(({ key, label }) => ({ href: NAV_ITEM_PATHS[key], label })),
  };
}
