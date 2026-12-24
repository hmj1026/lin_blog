import { SkipLink } from "@/components/skip-link";
import { EditorialFooter } from "@/components/layouts/editorial/footer";
import { EditorialHeader } from "@/components/layouts/editorial/header";
import { Footer } from "@/components/layouts/classic/footer";
import { LayoutPreviewBar } from "@/components/layout-preview-bar";
import { Navbar } from "@/components/layouts/classic/navbar";
import { getActiveLayout } from "@/lib/server/active-layout";

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const { layout, previewing } = await getActiveLayout();
  const editorial = layout === "EDITORIAL";

  return (
    <div className="min-h-screen" data-site-layout={layout.toLowerCase()}>
      <SkipLink />
      {editorial ? <EditorialHeader /> : <Navbar />}
      <main id="main-content" tabIndex={-1} className="pb-20 has-[[data-editorial-home]]:pb-0">{children}</main>
      {editorial ? <EditorialFooter /> : <Footer />}
      {previewing && <LayoutPreviewBar layout={layout} />}
    </div>
  );
}
