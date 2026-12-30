import { NavbarClient, type NavItem } from "./navbar-client";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { publicCategoryPath } from "@/lib/utils/url";
import { publicPageSwitches } from "@/modules/site-appearance/client";

/**
 * 公開頁導覽列。
 *
 * 輸出會進共用快取：不讀取登入狀態，讀取失敗直接拋錯（回退內容會被當成正常結果快取）。
 */
export async function Navbar() {
  const [settings, categories] = await Promise.all([
    siteSettingsQueries.getDefault(),
    postsQueries.listActiveCategories({ showInNav: true, visibleOnly: true }),
  ]);

  const navItems: NavItem[] = [{ href: "/", label: "首頁" }];
  if (settings?.showBlogLink ?? true) navItems.push({ href: "/blog", label: "部落格" });
  if (settings?.showAbout) navItems.push({ href: "/about", label: "關於我" });
  navItems.push(...categories.map((category) => ({
    href: publicCategoryPath(category),
    label: category.name,
  })));

  return (
    <NavbarClient
      navItems={navItems}
      showSearch={publicPageSwitches(settings).showSearchEntry}
      siteInfo={{
        brandLogo: settings?.brandLogo,
        siteName: siteDisplayName(settings?.siteName),
        tagline: settings?.brandLogo ? settings.siteTagline ?? undefined : undefined,
      }}
    />
  );
}
