import { NavbarClient, type NavItem } from "./navbar-client";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { postsQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { publicCategoryPath } from "@/lib/utils/url";
import { hasPublishedTools } from "@/lib/server/tools-page";
import { NAV_ITEM_PATHS, publicPageSwitches } from "@/modules/site-appearance/client";

/**
 * 公開頁導覽列。
 *
 * 輸出會進共用快取：不讀取登入狀態，讀取失敗直接拋錯（回退內容會被當成正常結果快取）。
 */
export async function Navbar() {
  const [settings, categories, homepage, servicesPage] = await Promise.all([
    siteSettingsQueries.getDefault(),
    postsQueries.listActiveCategories({ showInNav: true, visibleOnly: true }),
    siteAppearanceQueries.getHomepage(),
    sitePagesQueries.getServices(),
  ]);
  // 其餘導覽項目固定，只有服務項目與工具箱沿用共用導覽設定的開關與名稱
  const services = homepage.navItems.find(({ key }) => key === "services");
  const tools = homepage.navItems.find(({ key }) => key === "tools");
  const showTools = tools?.enabled && (await hasPublishedTools());

  const navItems: NavItem[] = [{ href: "/", label: "首頁" }];
  if (settings?.showBlogLink ?? true) navItems.push({ href: "/blog", label: "部落格" });
  if (settings?.showAbout) navItems.push({ href: "/about", label: "關於我" });
  if (services?.enabled && servicesPage.published) navItems.push({ href: NAV_ITEM_PATHS.services, label: services.label });
  if (showTools) navItems.push({ href: NAV_ITEM_PATHS.tools, label: tools.label });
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
