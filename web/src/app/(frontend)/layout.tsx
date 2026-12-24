import { SkipLink } from "@/components/skip-link";
import { LayoutPreviewBar } from "@/components/layout-preview-bar";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { getActiveLayout } from "@/lib/server/active-layout";

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const { layout, previewing } = await getActiveLayout();
  const { Header, Footer } = LAYOUT_COMPONENTS[layout];

  return (
    <div className="min-h-screen" data-site-layout={layout.toLowerCase()}>
      <SkipLink />
      <Header />
      {/* 首頁標示 data-flush-bottom 時緊接頁尾，不留間距 */}
      <main id="main-content" tabIndex={-1} className="pb-20 has-[[data-flush-bottom]]:pb-0">{children}</main>
      <Footer />
      {previewing && <LayoutPreviewBar layout={layout} />}
    </div>
  );
}
