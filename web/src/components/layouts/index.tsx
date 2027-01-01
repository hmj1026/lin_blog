import "server-only";
import type { ReactNode } from "react";
import { ClassicHome } from "@/components/layouts/classic/home";
import { Footer } from "@/components/layouts/classic/footer";
import { Navbar } from "@/components/layouts/classic/navbar";
import { EditorialFooter } from "@/components/layouts/editorial/footer";
import { EditorialHeader } from "@/components/layouts/editorial/header";
import { EditorialHome } from "@/components/layouts/editorial/home";
import { NotebookFooter } from "@/components/layouts/notebook/footer";
import { NotebookHeader } from "@/components/layouts/notebook/header";
import { NotebookHome } from "@/components/layouts/notebook/home";
import { V9Footer } from "@/components/layouts/v9/footer";
import { V9Header } from "@/components/layouts/v9/header";
import { V9Home } from "@/components/layouts/v9/home";
import { V9Case } from "./v9/templates/case";
import { V9Post } from "./v9/templates/post";
import { V9ContentPage } from "./v9/templates/content-page";
import { V9Services } from "./v9/templates/services";
import { V9CaseList } from "./v9/templates/case-list";
import { V9Contact } from "./v9/templates/contact";
import { V9PostList } from "./v9/templates/post-list";
import { V9ToolList } from "./v9/templates/tool-list";
import { V9ToolDetail } from "./v9/templates/tool-detail";
import type { PageTemplates } from "@/components/templates/types";
import { getEditorialHome } from "@/lib/server/storefront";
import { getV9Home } from "@/lib/server/storefront-v9";
import type { Homepage, SiteLayout } from "@/modules/site-appearance/client";

/** homepage 只由草稿預覽傳入；使用共用首頁設定的版型須以它取代公開內容。 */
type ServerComponent = (props: { homepage?: Homepage; hideCta?: boolean }) => ReactNode | Promise<ReactNode>;

type LayoutComponents = {
  Header: ServerComponent;
  Footer: ServerComponent;
  Home: ServerComponent;
  /** 版型自訂的內頁範本；沒有提供的頁面用 components/templates 的共用範本。 */
  templates?: Partial<PageTemplates>;
};

/** 每種版型的畫面元件；頁首、頁尾與首頁必備。後台只需要名稱時請用 SITE_LAYOUT_REGISTRY。 */
export const LAYOUT_COMPONENTS: Record<SiteLayout, LayoutComponents> = {
  CLASSIC: { Header: Navbar, Footer, Home: ClassicHome },
  EDITORIAL: {
    Header: EditorialHeader,
    Footer: EditorialFooter,
    Home: async ({ homepage }) => <EditorialHome {...await getEditorialHome(homepage)} />,
  },
  NOTEBOOK: {
    Header: NotebookHeader,
    Footer: NotebookFooter,
    Home: async ({ homepage }) => <NotebookHome {...await getEditorialHome(homepage)} />,
  },
  V9: {
    Header: V9Header,
    templates: {
      postList: V9PostList, post: V9Post, caseList: V9CaseList, case: V9Case, services: V9Services,
      contentPage: V9ContentPage, contact: V9Contact,
      toolList: V9ToolList, toolDetail: V9ToolDetail,
    },
    Footer: V9Footer,
    Home: async ({ homepage }) => <V9Home {...await getV9Home(homepage)} />,
  },
};
