import { siteDisplayName } from "@/lib/utils/site-display-name";
import { formatTaipeiYear } from "@/lib/format";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { SocialLinks } from "@/components/social-links";
import { postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { hasPublishedTools } from "@/lib/server/tools-page";
import { publicCategoryPath } from "@/lib/utils/url";
import { NAV_ITEM_PATHS, publicPageSwitches } from "@/modules/site-appearance/client";

/**
 * 公開頁頁尾。
 *
 * 輸出會進共用快取：讀取失敗直接拋錯；只有設定欄位留空時才用預設文案。
 */
export async function Footer() {
  const [settings, categories, homepage] = await Promise.all([
    siteSettingsQueries.getDefault(),
    postsQueries.listActiveCategories({ showInNav: true, visibleOnly: true }),
    siteAppearanceQueries.getHomepage(),
  ]);
  const tools = homepage.navItems.find(({ key }) => key === "tools");
  const showTools = tools?.enabled && (await hasPublishedTools());

  const siteName = siteDisplayName(settings?.siteName);
  const siteTagline = settings?.siteTagline || "";
  const siteDescription =
    settings?.siteDescription || "分享以社群為中心的內容策略、設計實務與 Newsletter 心法，讓每一篇文章都能啟動對話與行動。";
  const contactEmail = settings?.contactEmail || "hello@lin.blog";
  const copyrightText = settings?.copyrightText || "以內容連結社群";

  const quickLinks: Array<{ label: string; href: string }> = [];
  if (settings?.showBlogLink ?? true) quickLinks.push({ label: "部落格", href: "/blog" });
  if (showTools) quickLinks.push({ label: tools.label, href: NAV_ITEM_PATHS.tools });
  quickLinks.push(
    ...categories.map((c) => ({
      label: `分類：${c.name}`,
      href: publicCategoryPath(c),
    }))
  );

  return (
    <footer className="mt-20 border-t border-line bg-white/90 backdrop-blur-sm dark:bg-base-100">
      <div className="section-shell grid gap-12 py-12 md:grid-cols-[1.2fr_1fr_1fr]">
        <div className="space-y-4">
          <Logo brandLogo={settings?.brandLogo} siteName={siteName} tagline={siteTagline} />
          <p className="text-sm text-base-300 dark:text-base-600">
            {siteDescription}
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-primary">快速導覽</h3>
          <div className="mt-4 grid gap-2 text-sm text-base-300 dark:text-base-600">
            {quickLinks.map((link) => (
              <Link key={link.href} href={link.href as never} className="hover:text-primary">
                {link.label}
              </Link>
            ))}
          </div>
        </div>
        <div id="footer-contact" className="space-y-4">
          <h3 className="text-sm font-semibold text-primary">合作與諮詢</h3>
          <p className="text-sm text-base-300 dark:text-base-600">
            需要內容策略、設計審視或社群企劃？歡迎透過以下方式聯繫我。
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`mailto:${contactEmail}`}
              className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand/30 transition-all hover:-translate-y-1 hover:shadow-xl hover:shadow-brand/40"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              {contactEmail}
            </Link>
            {/* 社群連結按鈕 */}
            {publicPageSwitches(settings).showFooterSocial && <SocialLinks settings={settings} />}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-line py-4 text-center text-xs text-base-300 dark:text-base-600">
        <span suppressHydrationWarning>
          © {formatTaipeiYear(new Date())} {siteName} — {copyrightText}。
        </span>
        <Link
          href={"/privacy" as never}
          className="rounded-xs underline decoration-current/40 underline-offset-4 hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
        >
          隱私權說明
        </Link>
      </div>
    </footer>
  );
}
