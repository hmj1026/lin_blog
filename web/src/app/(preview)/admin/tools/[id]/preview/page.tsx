import type { Metadata } from "next";
import { createElement } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { PreviewFrame } from "@/components/preview-frame";
import { resolveTemplate } from "@/components/templates";
import { ToolDetail } from "@/components/templates/tool-detail";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { toolPageView } from "@/lib/server/tools-page";
import { siteAppearanceQueries, toolsQueries } from "@/lib/server-queries";
import { toolContentSchema, toolPublishProblems, type Tool } from "@/modules/tools/client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "工具預覽", robots: { index: false, follow: false } };

function Unreadable({ id, field }: { id: string; field: string }) {
  return (
    <main className="section-shell space-y-4 py-12">
      <p role="alert">草稿內容無法解析（{field}），無法預覽。請回編輯頁捨棄草稿後重新編輯。</p>
      <Link className="inline-flex min-h-11 items-center underline" href={`/admin/tools/${encodeURIComponent(id)}`}>回編輯頁</Link>
    </main>
  );
}

/** 以啟用中的版型與前台範本顯示草稿，沒有草稿時顯示工具資料。 */
export default async function ToolPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  if (!await requireAdminPage("posts:write")) return <AdminAccessDenied />;
  const { id } = await params;
  const [stored, draft, layout] = await Promise.all([
    toolsQueries.getAdmin(id), toolsQueries.draft(id), siteAppearanceQueries.getLayout(),
  ]);
  if (!stored) notFound();
  const source = (draft?.content ?? stored) as { slug?: unknown };
  const parsed = toolContentSchema.safeParse(source);
  if (!parsed.success) {
    // 沒有草稿時編輯頁同樣開不了，沒有可捨棄的東西
    if (!draft) notFound();
    return <Unreadable id={id} field={parsed.error.issues[0].path.join(".") || "整份內容"} />;
  }

  const tool = { ...parsed.data, slug: String(source.slug ?? stored.slug) } as Tool;
  // 無效的下載連結不做成連結（可能是 javascript: 之類的內容）
  if (tool.kind === "DOWNLOAD" && toolPublishProblems(tool).some(({ field }) => field === "url")) {
    tool.content = { ...tool.content, url: "" };
  }
  const { Header, Footer } = LAYOUT_COMPONENTS[layout];
  // 範本是版型登記的既有元件，不是在這裡建立的
  const content = createElement(resolveTemplate(layout, "toolDetail", ToolDetail), await toolPageView(tool));
  return (
    <PreviewFrame layout={layout}>
      <Header />
      <main className="pb-20 has-[[data-flush-bottom]]:pb-0">{content}</main>
      <Footer />
    </PreviewFrame>
  );
}
