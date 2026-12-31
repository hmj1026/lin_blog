import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import BlogPage from "@/app/(frontend)/blog/page";
import CasesPage from "@/app/(frontend)/cases/page";
import ContactPage from "@/app/(frontend)/contact/page";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { PreviewFrame } from "@/components/preview-frame";
import { ServicesTemplate } from "@/components/services-template";
import { SiteContentPage } from "@/components/site-content-page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { isPreviewView, type PreviewView } from "@/lib/preview-selection";
import { getServicesPageView } from "@/lib/server/storefront";
import { pageDraftQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { PAGE_DRAFT_PERMISSIONS, isDraftPage, type DraftPage } from "@/modules/page-drafts/client";
import {
  HOMEPAGE_LAYOUTS, isSiteLayout, mergeLayoutContent, resolvePageSwitches, SITE_LAYOUT_REGISTRY, toRenderableHomepage,
  type Homepage, type SiteLayout,
} from "@/modules/site-appearance/client";

// 草稿不可進任何快取：每次請求重新驗權與讀取
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "草稿預覽", robots: { index: false, follow: false } };

type Props = { params: Promise<{ page: string }>; searchParams: Promise<{ layout?: string; view?: string }> };
type AboutContent = {
  aboutTitle: string | null; aboutContent: string | null; aboutAllowRawHtml: boolean; aboutShowRawHtmlToc: boolean;
  aboutHideTitle?: boolean;
  aboutExcerpt?: string | null; aboutPortrait?: string | null; aboutPortraitAlt?: string | null;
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

type PreviewInput = { draft: object | undefined; active: SiteLayout; requested: string | undefined; view: PreviewView };

const closed = (name: string) => <p className="section-shell py-12">「{name}」頁面目前未公開，訪客看不到。</p>;

/** 版面圖片所在的內頁；文字是目前公開的內容，頁首與頁尾依草稿。 */
const VIEWS: Record<Exclude<PreviewView, "home">, (homepage: Homepage) => Promise<React.ReactNode>> = {
  async blog() {
    return <BlogPage searchParams={Promise.resolve({})} />;
  },
  async services() {
    const page = await sitePagesQueries.getServices();
    return page.published ? <ServicesTemplate {...await getServicesPageView(page)} /> : closed("服務項目");
  },
  async cases(homepage) {
    const settings = await siteSettingsQueries.getDefault();
    const open = settings?.showCases !== false && resolvePageSwitches(settings, homepage).showCases;
    return open ? <CasesPage searchParams={Promise.resolve({})} /> : closed("實戰案例");
  },
  async contact() {
    const settings = await siteSettingsQueries.getDefault();
    return settings?.showContact ? <ContactPage searchParams={Promise.resolve({})} /> : closed("合作聯絡");
  },
};

const PREVIEWS: Record<DraftPage, (input: PreviewInput) => Promise<React.ReactNode>> = {
  async homepage({ draft, active, requested, view }) {
    const [stored, publicLayout] = await Promise.all([
      draft ?? siteAppearanceQueries.getHomepage(), siteAppearanceQueries.getLayoutContent(),
    ]);
    // 草稿沒有的版型欄位與鍵沿用公開的值；先併入再濾掉清空的圖片，清空才不會退回公開圖
    const homepage = toRenderableHomepage(mergeLayoutContent(publicLayout, stored) as Homepage);
    // 沒指定版型時跟著草稿的選擇；沒改選且公開版型不用共用首頁，改用有用到的版型
    const fallback = SITE_LAYOUT_REGISTRY[active].usesHomepage ? active : HOMEPAGE_LAYOUTS[0];
    const layout = [requested, (draft as Homepage | undefined)?.layout].find(isSiteLayout) ?? fallback;
    if (view !== "home") return render(layout, homepage, await VIEWS[view](homepage));
    const { Home } = LAYOUT_COMPONENTS[layout];
    return render(layout, homepage, <Home homepage={homepage} />);
  },

  async about({ draft, active }) {
    // 較早儲存的草稿沒有標題區欄位，與發布時一樣沿用目前公開的值
    const about = { ...await siteSettingsQueries.getDefault(), ...draft } as Partial<AboutContent>;
    return render(active, undefined, (
      <SiteContentPage
        title={about.aboutTitle?.trim() || "關於我"}
        content={about.aboutContent ?? null}
        allowRawHtml={about.aboutAllowRawHtml ?? false}
        showRawHtmlToc={about.aboutShowRawHtmlToc ?? false}
        hideTitle={about.aboutHideTitle}
        excerpt={about.aboutExcerpt}
        portrait={about.aboutPortrait}
        portraitAlt={about.aboutPortraitAlt}
        testId="about-page"
        previewing
      />
    ));
  },

  async collaboration({ draft, active }) {
    const page = { ...await sitePagesQueries.getCollaboration(), ...draft };
    return render(active, undefined, (
      <SiteContentPage {...page} title={page.title?.trim() || "合作邀約"} testId="collaboration-page" previewing />
    ));
  },

  async services({ draft, active }) {
    const page = { ...await sitePagesQueries.getServices(), ...draft };
    return render(active, undefined, <ServicesTemplate {...await getServicesPageView(page)} />);
  },
};

/** 以實際的版型顯示草稿，沒有草稿時顯示公開內容。 */
export default async function DraftPreviewPage({ params, searchParams }: Props) {
  if (!(await canPreview())) return <AdminAccessDenied />;
  const { page } = await params;
  if (!isDraftPage(page)) notFound();

  const [draft, active, { layout, view }] = await Promise.all([
    pageDraftQueries.get(page), siteAppearanceQueries.getLayout(), searchParams,
  ]);
  return PREVIEWS[page]({ draft: draft?.content, active, requested: layout, view: isPreviewView(view) ? view : "home" });
}
