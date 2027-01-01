import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { ToolsList } from "@/components/admin/tools-list";
import { toolsQueries } from "@/lib/server-queries";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { summarizeToolContent, toolName } from "@/modules/tools/client";

export const dynamic = "force-dynamic";

export default async function AdminToolsPage() {
  const permissions = await requireAdminPage("posts:write");
  if (!permissions) return <AdminAccessDenied />;
  const tools = await toolsQueries.listAdmin();
  return (
    <ToolsList tools={tools.map(({ id, kind, content, published, hasPendingChanges }) => ({
      id,
      kind,
      name: toolName(content),
      summary: String((content as { summary?: unknown } | null)?.summary ?? ""),
      detail: summarizeToolContent(kind, content),
      published,
      hasPendingChanges,
    }))} />
  );
}
