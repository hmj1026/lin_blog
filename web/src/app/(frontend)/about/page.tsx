import { notFound } from "next/navigation";
import { SiteContentPage } from "@/components/site-content-page";
import { logger } from "@/lib/logger";
import { siteSettingsQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

export default async function AboutPage() {
  let settings;
  try {
    settings = await siteSettingsQueries.getDefault();
  } catch {
    logger.error("about.settings_load_failed", { code: "QUERY_FAILED" });
    return notFound();
  }
  if (!settings?.showAbout) return notFound();

  const title = settings.aboutTitle?.trim() ? settings.aboutTitle : "關於我";
  return (
    <SiteContentPage
      title={title}
      content={settings.aboutContent}
      allowRawHtml={settings.aboutAllowRawHtml}
      showRawHtmlToc={settings.aboutShowRawHtmlToc}
      testId="about-page"
    />
  );
}
