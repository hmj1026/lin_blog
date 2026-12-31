import { notFound } from "next/navigation";
import { renderPageContent } from "@/components/page-content";
import { getTemplate } from "@/components/templates";
import { SiteContentPage } from "@/components/templates/site-content-page";
import { sitePagesQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

/** 未發布時回傳 null；讀取失敗則拋錯，避免搜尋引擎把暫時故障當成頁面已移除。 */
async function getPublishedPage() {
  const page = await sitePagesQueries.getCollaboration();
  return page.published ? { ...page, title: page.title?.trim() || "合作邀約" } : null;
}

export async function generateMetadata() {
  const page = await getPublishedPage();
  if (!page) return {};
  return {
    title: page.seoTitle?.trim() || page.title,
    description: page.seoDescription?.trim() || undefined,
    alternates: { canonical: "/collaboration" },
  };
}

export default async function CollaborationPage() {
  const page = await getPublishedPage();
  if (!page) return notFound();
  const ContentPage = await getTemplate("contentPage", SiteContentPage);
  return <ContentPage kind="collaboration" title={page.title} content={renderPageContent(page)} showRawHtmlToc={page.showRawHtmlToc} />;
}
