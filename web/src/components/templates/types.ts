import type { ReactNode } from "react";
import type { BlogListProps } from "@/components/templates/blog-list";
import type { CaseListProps } from "@/components/templates/case-list";
import type { ContactProps } from "@/components/templates/contact";
import type { LifeListProps } from "@/components/templates/life-list";
import type { SearchListProps } from "@/components/templates/search-list";
import type { ServicesProps } from "@/components/templates/services-template";
import type { TaxonomyListProps } from "@/components/templates/taxonomy-list";
import type { TemplatePost } from "@/lib/frontend/template-post";
import type { prepareForRender } from "@/lib/content-pipeline";
import type { PublicCaseInfo } from "@/modules/posts/client";

/**
 * 處理後的內文與目錄。inline 的 html 已消毒，可直接輸出；
 * iframe 的 rawHtml 未消毒，只能交給 RawHtmlPostFrame 在沙箱中顯示。
 * 型別刻意用 unknown（執行期是字串），直接放進 dangerouslySetInnerHTML 會無法通過型別檢查。
 */
export type RenderedContent = { tocItems: ReturnType<typeof prepareForRender>["tocItems"] } & (
  | { strategy: "inline"; html: string }
  | { strategy: "iframe"; rawHtml: unknown }
);

/** 探索面板（搜尋／訂閱／熱門／最新）的三種排法，由路由準備好，範本只決定放哪裡。 */
export type DiscoverySlots = { sidebar: ReactNode; stacked: ReactNode; grid: ReactNode };

/** 結構化資料與瀏覽計數由路由輸出，不在範本的資料裡。 */
export type PostTemplateProps = {
  post: TemplatePost;
  content: RenderedContent;
  related: TemplatePost[];
  discovery: DiscoverySlots;
  /** 分享用的完整網址。 */
  shareUrl: string;
};

export type CaseTemplateProps = PostTemplateProps & {
  caseStudy: {
    info: PublicCaseInfo | null;
    /** 合作聯絡連結；沒有已發布的聯絡頁時為 null。 */
    contactHref: string | null;
  };
};

export type ContentPageProps = {
  kind: "about" | "collaboration";
  title: string;
  content: RenderedContent;
  showRawHtmlToc: boolean;
  /** 只由草稿預覽傳入：原始 HTML 內容的連結不導頁。 */
  previewing?: boolean;
  /** 不顯示標題區，標題只提供給搜尋引擎與輔助科技。 */
  hideTitle?: boolean;
  /** 摘要與圖片顯示在內文之前；皆留空時不輸出任何節點。 */
  excerpt?: string | null;
  portrait?: string | null;
  portraitAlt?: string | null;
  /** 關於我下方的精選案例；共用範本不使用。 */
  featuredCase?: import("@/lib/server/storefront").FeaturedCaseView | null;
};

/** 文章列表類頁面；以 kind 區分頁面，各自帶該頁需要的資料。 */
export type PostListProps =
  | ({ kind: "blog" } & BlogListProps)
  | ({ kind: "category" | "tag" } & TaxonomyListProps)
  | ({ kind: "life" } & LifeListProps)
  | ({ kind: "search" } & SearchListProps);

/** 範本必須是同步元件：頁面單元測試只 await 路由本身。 */
export type PageTemplate<P> = (props: P) => Exclude<ReactNode, Promise<unknown>>;

/** 公開內頁的範本。路由負責讀取資料與判斷能否公開，範本只呈現傳入的資料。 */
export type PageTemplates = {
  toolList: PageTemplate<import("@/components/templates/tool-list").ToolListProps>;
  toolDetail: PageTemplate<import("@/components/templates/tool-detail").ToolDetailProps>;
  postList: PageTemplate<PostListProps>;
  post: PageTemplate<PostTemplateProps>;
  caseList: PageTemplate<CaseListProps>;
  case: PageTemplate<CaseTemplateProps>;
  services: PageTemplate<ServicesProps>;
  contentPage: PageTemplate<ContentPageProps>;
  contact: PageTemplate<ContactProps>;
};
