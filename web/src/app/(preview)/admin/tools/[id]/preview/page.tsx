import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { ToolPreviewContent } from "@/components/admin/tool-preview-content";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { toolsQueries } from "@/lib/server-queries";
import { parseToolContent } from "@/modules/tools/client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "工具預覽", robots: { index: false, follow: false } };

export default async function ToolPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  if (!await requireAdminPage("posts:write")) return <AdminAccessDenied />;
  const { id } = await params;
  const [stored, draft] = await Promise.all([toolsQueries.getAdmin(id), toolsQueries.draft(id)]);
  if (!stored) notFound();
  const tool = parseToolContent(draft?.content ?? stored);
  if (!tool) notFound();
  return <ToolPreviewContent tool={tool} />;
}
