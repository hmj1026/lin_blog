import { Footer } from "@/components/footer";
import { LayoutPreviewBar } from "@/components/layout-preview-bar";
import { Navbar } from "@/components/navbar";
import { getActiveLayout } from "@/lib/server/active-layout";

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const { layout, previewing } = await getActiveLayout();

  return (
    <div className="min-h-screen" data-site-layout={layout.toLowerCase()}>
      <Navbar />
      <main className="pb-20">{children}</main>
      <Footer />
      {previewing && <LayoutPreviewBar layout={layout} />}
    </div>
  );
}
