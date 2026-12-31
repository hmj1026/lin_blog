import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTemplate } from "@/components/templates";
import { ServicesTemplate } from "@/components/templates/services-template";
import { getPagePlacements } from "@/lib/server/page-image";
import { getServicesPageView } from "@/lib/server/storefront";
import { sitePagesQueries } from "@/lib/server-queries";
import { toServicesView } from "@/modules/site-pages/client";

export const dynamic = "force-dynamic";

/** 未公開時回傳 null；讀取失敗則拋錯，避免搜尋引擎把暫時故障當成頁面已移除。 */
async function getPublishedPage() {
  const page = await sitePagesQueries.getServices();
  return page.published ? page : null;
}

export async function generateMetadata(): Promise<Metadata> {
  const page = await getPublishedPage();
  if (!page) return {};
  const title = page.seoTitle || toServicesView(page).title;
  const description = page.seoDescription || page.intro || undefined;
  const image = page.ogImage || "/og-default.jpg";
  return {
    title,
    description,
    alternates: { canonical: "/services" },
    openGraph: { title, description, url: "/services", type: "website", images: [{ url: image }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function ServicesPage() {
  const page = await getPublishedPage();
  if (!page) return notFound();
  const view = await getServicesPageView(page);
  const Services = await getTemplate("services", ServicesTemplate);
  return <Services {...view} placements={await getPagePlacements()} />;
}
