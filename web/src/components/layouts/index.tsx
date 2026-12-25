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
import { getEditorialHome } from "@/lib/server/editorial-home";
import type { Homepage, SiteLayout } from "@/modules/site-appearance/client";

/** homepage 只由草稿預覽傳入；使用共用首頁設定的版型須以它取代公開內容。 */
type ServerComponent = (props: { homepage?: Homepage }) => ReactNode | Promise<ReactNode>;

/** 每種版型的畫面元件；少了任何一項就無法通過型別檢查。後台只需要名稱時請用 SITE_LAYOUT_REGISTRY。 */
export const LAYOUT_COMPONENTS: Record<SiteLayout, { Header: ServerComponent; Footer: ServerComponent; Home: ServerComponent }> = {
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
};
