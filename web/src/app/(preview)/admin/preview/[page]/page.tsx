import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import BlogPage from "@/app/(frontend)/blog/page";
import CasesPage from "@/app/(frontend)/cases/page";
import ContactPage from "@/app/(frontend)/contact/page";
import ToolsPage from "@/app/(frontend)/tools/page";
import { ToolList } from "@/components/templates/tool-list";
import { listPublicTools } from "@/lib/server/tools-page";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { PreviewFrame } from "@/components/preview-frame";
import { renderPageContent } from "@/components/page-content";
import { resolveTemplate } from "@/components/templates";
import { CaseListTemplate } from "@/components/templates/case-list";
import { ContactTemplate } from "@/components/templates/contact";
import { PostListTemplate } from "@/components/templates/post-list";
import type { PageTemplates } from "@/components/templates/types";
import { ServicesTemplate } from "@/components/templates/services-template";
import { SiteContentPage } from "@/components/templates/site-content-page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { isPreviewView, type PreviewView } from "@/lib/preview-selection";
import { getHomeFeaturedCase, getServicesPageView } from "@/lib/server/storefront";
import { pageDraftQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { PAGE_DRAFT_PERMISSIONS, isDraftPage, type DraftPage } from "@/modules/page-drafts/client";
import {
  HOMEPAGE_LAYOUTS, isSiteLayout, mergeLayoutContent, resolvePageSwitches, SITE_LAYOUT_REGISTRY, toRenderableHomepage,
  type Homepage, type Placement, type SiteLayout,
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

/** `hideCta`：合作聯絡頁本身就是目的地；公開頁依網址判斷，預覽網址判斷不出來。 */
function render(layout: SiteLayout, homepage: Homepage | undefined, content: React.ReactNode, hideCta = false) {
  const { Header, Footer } = LAYOUT_COMPONENTS[layout];
  return (
    <PreviewFrame layout={layout} selectable={Boolean(homepage)}>
      <Header homepage={homepage} />
      <main className="pb-20 has-[[data-flush-bottom]]:pb-0">{content}</main>
      <Footer homepage={homepage} hideCta={hideCta} />
    </PreviewFrame>
  );
}

/** 首頁草稿併入公開內容；沒有草稿時就是公開內容。 */
async function readDraftHomepage(draft: object | undefined): Promise<Homepage> {
  const [stored, publicLayout] = await Promise.all([
    draft ?? siteAppearanceQueries.getHomepage(), siteAppearanceQueries.getLayoutContent(),
  ]);
  // 草稿沒有的版型欄位與鍵沿用公開的值；先併入再濾掉清空的圖片，清空才不會退回公開圖
  return toRenderableHomepage(mergeLayoutContent(publicLayout, stored) as Homepage);
}

type PreviewInput = {
  draft: object | undefined; active: SiteLayout;
  /** 其他頁面的版面圖片與首頁指定案例跟著首頁草稿。 */
  homepageDraft: object | undefined; requested: string | undefined; view: PreviewView;
  /** 首頁草稿改選的版型；沒有改選時是 undefined。 */
  selected: SiteLayout | undefined;
};

const closed = (name: string) => <p className="section-shell py-12">「{name}」頁面目前未公開，訪客看不到。</p>;

/**
 * 公開頁依公開中的版型挑範本；這裡取它準備好的資料，改交給預覽版型的範本，頁首圖片換成草稿的。
 * 公開頁直接回傳範本元素，由 `page-templates.test.tsx` 固定。
 */
async function withTemplate<K extends keyof PageTemplates>(
  layout: SiteLayout, key: K, shared: PageTemplates[K], page: Promise<React.ReactElement>, headerImage: Placement | undefined,
) {
  const Template = resolveTemplate(layout, key, shared) as React.FunctionComponent<object>;
  return <Template {...(await page).props as object} {...{ headerImage }} />;
}

/** 版面圖片所在的內頁；文字是目前公開的內容，頁首、頁尾、範本與版面圖片依草稿。 */
const VIEWS: Record<Exclude<PreviewView, "home">, (layout: SiteLayout, homepage: Homepage) => Promise<React.ReactNode>> = {
  async blog(layout, homepage) {
    return withTemplate(layout, "postList", PostListTemplate, BlogPage({ searchParams: Promise.resolve({}) }),
      homepage.placements?.["blog-header"]);
  },
  async services(layout, homepage) {
    const page = await sitePagesQueries.getServices();
    if (!page.published) return closed("服務項目");
    const Services = resolveTemplate(layout, "services", ServicesTemplate);
    return <Services {...await getServicesPageView(page)} placements={homepage.placements ?? {}} />;
  },
  async cases(layout, homepage) {
    const settings = await siteSettingsQueries.getDefault();
    const open = settings?.showCases !== false && resolvePageSwitches(settings, homepage).showCases;
    if (!open) return closed("實戰案例");
    return withTemplate(layout, "caseList", CaseListTemplate, CasesPage({ searchParams: Promise.resolve({}) }),
      homepage.placements?.["cases-header"]);
  },
  async tools(layout, homepage) {
    if (!(await listPublicTools()).length) return closed("行銷工具箱");
    return withTemplate(layout, "toolList", ToolList, ToolsPage(), homepage.placements?.["tools-header"]);
  },
  async contact(layout, homepage) {
    const settings = await siteSettingsQueries.getDefault();
    if (!settings?.showContact) return closed("合作聯絡");
    return withTemplate(layout, "contact", ContactTemplate, ContactPage({ searchParams: Promise.resolve({}) }),
      homepage.placements?.["contact-header"]);
  },
};

const PREVIEWS: Record<DraftPage, (input: PreviewInput) => Promise<React.ReactNode>> = {
  async homepage({ draft, active, selected, requested, view }) {
    const homepage = await readDraftHomepage(draft);
    // 沒指定版型時跟著草稿的選擇；沒改選且公開版型不用共用首頁，首頁改用有用到的版型
    const fallback = view === "home" && !SITE_LAYOUT_REGISTRY[active].usesHomepage ? HOMEPAGE_LAYOUTS[0] : active;
    const layout = [requested, selected].find(isSiteLayout) ?? fallback;
    if (view !== "home") return render(layout, homepage, await VIEWS[view](layout, homepage), view === "contact");
    const { Home } = LAYOUT_COMPONENTS[layout];
    return render(layout, homepage, <Home homepage={homepage} />);
  },

  async about({ draft, homepageDraft, active, selected }) {
    const layout = selected ?? active;
    // 較早儲存的草稿沒有標題區欄位，與發布時一樣沿用目前公開的值
    const about = { ...await siteSettingsQueries.getDefault(), ...draft } as Partial<AboutContent>;
    const ContentPage = resolveTemplate(layout, "contentPage", SiteContentPage);
    const featuredCase = layout === "V9" ? await getHomeFeaturedCase(await readDraftHomepage(homepageDraft)) : null;
    return render(layout, undefined, (
      <ContentPage
        featuredCase={featuredCase}
        kind="about"
        title={about.aboutTitle?.trim() || "關於我"}
        content={renderPageContent({
          content: about.aboutContent, allowRawHtml: about.aboutAllowRawHtml ?? false, portrait: about.aboutPortrait,
        })}
        showRawHtmlToc={about.aboutShowRawHtmlToc ?? false}
        hideTitle={about.aboutHideTitle}
        excerpt={about.aboutExcerpt}
        portrait={about.aboutPortrait}
        portraitAlt={about.aboutPortraitAlt}
        previewing
      />
    ));
  },

  async collaboration({ draft, active, selected }) {
    const layout = selected ?? active;
    const page = { ...await sitePagesQueries.getCollaboration(), ...draft };
    const ContentPage = resolveTemplate(layout, "contentPage", SiteContentPage);
    return render(layout, undefined, (
      <ContentPage kind="collaboration" title={page.title?.trim() || "合作邀約"} content={renderPageContent(page)}
        showRawHtmlToc={page.showRawHtmlToc} previewing />
    ));
  },

  async services({ draft, homepageDraft, active, selected }) {
    const layout = selected ?? active;
    const page = { ...await sitePagesQueries.getServices(), ...draft };
    const Services = resolveTemplate(layout, "services", ServicesTemplate);
    // 版面圖片屬於首頁草稿；精選案例由服務頁自己的草稿指定
    const { placements } = await readDraftHomepage(homepageDraft);
    return render(layout, undefined, <Services {...await getServicesPageView(page)} placements={placements} />);
  },
};

/** 以實際的版型顯示草稿，沒有草稿時顯示公開內容。 */
export default async function DraftPreviewPage({ params, searchParams }: Props) {
  if (!(await canPreview())) return <AdminAccessDenied />;
  const { page } = await params;
  if (!isDraftPage(page)) notFound();

  const [draft, homepageDraft, active, { layout, view }] = await Promise.all([
    pageDraftQueries.get(page),
    // 版型選在首頁草稿裡，其他頁面的預覽也要跟著它
    page === "homepage" ? null : pageDraftQueries.get("homepage"),
    siteAppearanceQueries.getLayout(), searchParams,
  ]);
  const chosen = ((page === "homepage" ? draft : homepageDraft)?.content as Homepage | undefined)?.layout;
  return PREVIEWS[page]({
    draft: draft?.content, homepageDraft: homepageDraft?.content, active, selected: isSiteLayout(chosen) ? chosen : undefined,
    requested: layout, view: isPreviewView(view) ? view : "home",
  });
}
