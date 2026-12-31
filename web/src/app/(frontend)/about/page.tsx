import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { renderPageContent } from "@/components/page-content";
import { getTemplate } from "@/components/templates";
import { SiteContentPage } from "@/components/templates/site-content-page";
import { logger } from "@/lib/logger";
import { getActiveLayout, getHomeFeaturedCase } from "@/lib/server/storefront";
import { siteSettingsQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

/** 未啟用或讀取失敗時回傳 null，頁面回 404。 */
async function getAbout() {
  let settings;
  try {
    settings = await siteSettingsQueries.getDefault();
  } catch {
    logger.error("about.settings_load_failed", { code: "QUERY_FAILED" });
    return null;
  }
  if (!settings?.showAbout) return null;
  return { settings, title: settings.aboutTitle?.trim() ? settings.aboutTitle : "關於我" };
}

export async function generateMetadata(): Promise<Metadata> {
  const about = await getAbout();
  if (!about) return {};
  const { settings } = about;
  const title = settings.aboutSeoTitle || about.title;
  const description = settings.aboutSeoDescription || settings.aboutExcerpt || settings.siteDescription?.trim();
  // 沒有說明時整個省略，沿用網站預設
  const summary = { title, ...(description ? { description } : {}) };
  return { ...summary, openGraph: { ...summary, url: "/about", type: "website" }, alternates: { canonical: "/about" } };
}

export default async function AboutPage() {
  const about = await getAbout();
  if (!about) return notFound();
  const { settings, title } = about;
  const ContentPage = await getTemplate("contentPage", SiteContentPage);
  // 只有 V9 在關於我下方放精選案例
  const featuredCase = (await getActiveLayout()).layout === "V9" ? await getHomeFeaturedCase() : null;
  return (
    <ContentPage
      featuredCase={featuredCase}
      kind="about"
      title={title}
      hideTitle={settings.aboutHideTitle}
      excerpt={settings.aboutExcerpt}
      portrait={settings.aboutPortrait}
      portraitAlt={settings.aboutPortraitAlt}
      content={renderPageContent({
        content: settings.aboutContent, allowRawHtml: settings.aboutAllowRawHtml, portrait: settings.aboutPortrait,
      })}
      showRawHtmlToc={settings.aboutShowRawHtmlToc}
    />
  );
}
