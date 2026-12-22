import { EditorialFooter } from "@/components/editorial/footer";
import { EditorialHeader } from "@/components/editorial/header";
import { Footer } from "@/components/footer";
import { LayoutPreviewBar } from "@/components/layout-preview-bar";
import { Navbar } from "@/components/navbar";
import { getActiveLayout } from "@/lib/server/active-layout";

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const { layout, previewing } = await getActiveLayout();
  const editorial = layout === "EDITORIAL";

  return (
    <div className="min-h-screen" data-site-layout={layout.toLowerCase()}>
      {editorial ? <EditorialHeader /> : <Navbar />}
      <main className="pb-20 has-[[data-editorial-home]]:pb-0">{children}</main>
      {editorial ? <EditorialFooter /> : <Footer />}
      {previewing && <LayoutPreviewBar layout={layout} />}
    </div>
  );
}
