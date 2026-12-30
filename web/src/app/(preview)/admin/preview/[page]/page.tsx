import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { PreviewFrame } from "@/components/preview-frame";
import { SiteContentPage } from "@/components/site-content-page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { pageDraftQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { PAGE_DRAFT_PERMISSIONS, isDraftPage } from "@/modules/page-drafts/client";
import { HOMEPAGE_LAYOUTS, toRenderableHomepage, type Homepage, type SiteLayout } from "@/modules/site-appearance/client";

// 草稿不可進任何快取：每次請求重新驗權與讀取
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "草稿預覽", robots: { index: false, follow: false } };

type Props = { params: Promise<{ page: string }>; searchParams: Promise<{ layout?: string }> };
type AboutContent = {
  aboutTitle: string | null; aboutContent: string | null; aboutAllowRawHtml: boolean; aboutShowRawHtmlToc: boolean;
  aboutHideTitle?: boolean;
};

async function canPreview(): Promise<boolean> {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  const roleId = session.user.roleId;
  return Boolean(roleId)
    && await roleHasPermission(roleId!, "admin:access")
    && await roleHasAnyPermission(roleId!, PAGE_DRAFT_PERMISSIONS);
}

function render(layout: SiteLayout, homepage: Homepage | undefined, content: React.ReactNode) {
  const { Header, Footer } = LAYOUT_COMPONENTS[layout];
  return (
    <PreviewFrame layout={layout} selectable={Boolean(homepage)}>
      <Header homepage={homepage} />
      <main className="pb-20 has-[[data-flush-bottom]]:pb-0">{content}</main>
      <Footer homepage={homepage} />
    </PreviewFrame>
  );
}

/** 以實際的版型顯示草稿，沒有草稿時顯示公開內容。 */
export default async function DraftPreviewPage({ params, searchParams }: Props) {
  if (!(await canPreview())) return <AdminAccessDenied />;
  const { page } = await params;
  if (!isDraftPage(page)) notFound();

  const [draft, active] = await Promise.all([pageDraftQueries.get(page), siteAppearanceQueries.getLayout()]);
  if (page === "about") {
    // 較早儲存的草稿沒有標題區欄位，與發布時一樣沿用目前公開的值
    const about = { ...await siteSettingsQueries.getDefault(), ...draft?.content } as Partial<AboutContent>;
    return render(active, undefined, (
      <SiteContentPage
        title={about.aboutTitle?.trim() || "關於我"}
        content={about.aboutContent ?? null}
        allowRawHtml={about.aboutAllowRawHtml ?? false}
        showRawHtmlToc={about.aboutShowRawHtmlToc ?? false}
        hideTitle={about.aboutHideTitle}
        testId="about-page"
        previewing
      />
    ));
  }

  const requested = (await searchParams).layout;
  const layout = HOMEPAGE_LAYOUTS.find((key) => key === requested)
    ?? HOMEPAGE_LAYOUTS.find((key) => key === active)
    ?? HOMEPAGE_LAYOUTS[0];
  const homepage = toRenderableHomepage((draft?.content ?? await siteAppearanceQueries.getHomepage()) as Homepage);
  const { Home } = LAYOUT_COMPONENTS[layout];
  return render(layout, homepage, <Home homepage={homepage} />);
}
