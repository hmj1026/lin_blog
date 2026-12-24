import "server-only";
import type { ReactNode } from "react";
import { ClassicHome } from "@/components/layouts/classic/home";
import { Footer } from "@/components/layouts/classic/footer";
import { Navbar } from "@/components/layouts/classic/navbar";
import { EditorialFooter } from "@/components/layouts/editorial/footer";
import { EditorialHeader } from "@/components/layouts/editorial/header";
import { EditorialHome } from "@/components/layouts/editorial/home";
import { getEditorialHome } from "@/lib/server/editorial-home";
import type { SiteLayout } from "@/modules/site-appearance/client";

type ServerComponent = () => ReactNode | Promise<ReactNode>;

/** 每種版型的畫面元件；少了任何一項就無法通過型別檢查。後台只需要名稱時請用 SITE_LAYOUT_REGISTRY。 */
export const LAYOUT_COMPONENTS: Record<SiteLayout, { Header: ServerComponent; Footer: ServerComponent; Home: ServerComponent }> = {
  CLASSIC: { Header: Navbar, Footer, Home: ClassicHome },
  EDITORIAL: {
    Header: EditorialHeader,
    Footer: EditorialFooter,
    Home: async () => <EditorialHome {...await getEditorialHome()} />,
  },
};
