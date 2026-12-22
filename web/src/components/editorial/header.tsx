import { EditorialHeaderClient } from "@/components/editorial/header-client";
import { siteDisplayName } from "@/lib/frontend/public-settings";
import { getPublishedPages } from "@/lib/server/published-pages";
import { siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { NAV_ITEM_PATHS } from "@/modules/site-appearance/client";

/** 編輯風頁首。輸出會進共用快取：不讀取登入狀態，讀取失敗直接拋錯。 */
export async function EditorialHeader() {
  const [settings, { navItems }, pages] = await Promise.all([
    siteSettingsQueries.getDefault(),
    siteAppearanceQueries.getHomepage(),
    getPublishedPages(),
  ]);
  const visible = navItems.filter(({ key, enabled }) => pages[key] && (enabled || key === "blog" || key === "about"));

  return (
    <EditorialHeaderClient
      siteName={siteDisplayName(settings?.siteName)}
      brandLogo={settings?.brandLogo}
      navItems={visible.map(({ key, label }) => ({ href: NAV_ITEM_PATHS[key], label }))}
    />
  );
}
