import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { ToolEditor } from "@/components/admin/tool-editor";
import { UnreadableToolDraft } from "@/components/admin/unreadable-tool-draft";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { postsQueries, toolsQueries } from "@/lib/server-queries";
import { isReadablePost } from "@/modules/posts";
import { parseToolContent, type Tool } from "@/modules/tools/client";

export const dynamic = "force-dynamic";

const isReadableDraft = (content: unknown) =>
  parseToolContent(content) !== null && typeof (content as { slug?: unknown }).slug === "string";

export default async function AdminToolEditPage({ params }: { params: Promise<{ id: string }> }) {
  const permission = await requireAdminPage("posts:write");
  if (!permission) return <AdminAccessDenied />;
  const { id } = await params;
  const publicRevision = await toolsQueries.publicRevision(id);
  const [tool, draft, posts] = await Promise.all([
    toolsQueries.getAdmin(id),
    toolsQueries.draft(id),
    // 案例頁可能整體關閉，「用完之後看什麼」只列文章
    postsQueries.listPublishedPosts({ type: "ARTICLE" }),
  ]);
  if (!tool) notFound();
  if (draft && !isReadableDraft(draft.content)) return <UnreadableToolDraft id={id} revision={draft.revision} />;
  const parsed = parseToolContent(tool);
  if (!parsed) notFound();
  const initial: Tool = { ...parsed, slug: tool.slug };
  const draftContent = draft?.content as Tool | undefined;
  return (
    <ToolEditor
      id={id}
      initial={initial}
      draft={draft && draftContent ? {
        content: draftContent,
        revision: draft.revision,
        editorName: draft.editorName,
        updatedAt: draft.updatedAt,
      } : null}
      publicRevision={publicRevision}
      published={tool.published}
      publicSlug={tool.publicSlug}
      posts={posts.filter((post) => isReadablePost(post, { allowDraft: false }))
        .map(({ id: postId, title }) => ({ id: postId, title }))}
    />
  );
}
