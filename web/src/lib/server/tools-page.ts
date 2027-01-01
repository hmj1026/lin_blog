import "server-only";
import { cache } from "react";
import { logger } from "@/lib/logger";
import { prepareForRender } from "@/lib/content-pipeline";
import { postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { contentPath } from "@/lib/utils/url";
import { isReadablePost } from "@/modules/posts";
import { toolPublicQueries } from "@/modules/tools";
import { toPublicTool, type PublicTool } from "@/modules/tools/domain/public-view";

function parse(row: Parameters<typeof toPublicTool>[0] & { id: string }) {
  const tool = toPublicTool(row);
  if (!tool) logger.error("tools.invalid_content", { code: "INVALID_TOOL", slug: row.slug, id: row.id });
  return tool;
}

async function nextLink(next: PublicTool["content"]["next"]): Promise<{ href: string; label: string } | null> {
  if (next.type === "services") {
    return (await sitePagesQueries.getServices()).published ? { href: "/services", label: "看看我能幫什麼" } : null;
  }
  if (next.type !== "post") return null;
  const post = await postsQueries.getPostById(next.postId);
  if (!post || !isReadablePost(post, { allowDraft: false })) return null;
  if (post.type === "CASE" && !((await siteSettingsQueries.getDefault())?.showCases ?? true)) return null;
  return { href: contentPath(post.slug, post.type), label: post.title };
}

/** 頁面只需要 `next` 的解析結果與清理後的內文：不帶出未公開文章的 id，也不讓內文重複一份。 */
function forPage(tool: PublicTool): PublicTool {
  const next = { type: "none" as const };
  if (tool.kind === "ARTICLE") return { ...tool, content: { ...tool.content, next, html: "" } };
  return { ...tool, content: { ...tool.content, next } } as PublicTool;
}

export const listPublicTools = cache(async () => (await toolPublicQueries.list()).flatMap((row) => {
  const tool = parse(row);
  return tool ? [{ ...tool, updatedAt: row.updatedAt }] : [];
}));
export const getPublicTool = cache(async (slug: string) => {
  const row = await toolPublicQueries.getBySlug(slug);
  if (!row) return null;
  const tool = parse(row);
  if (!tool) return null;
  const next = await nextLink(tool.content.next);
  const html = tool.kind === "ARTICLE" ? prepareForRender(tool.content.html, false).html : null;
  return { tool: forPage(tool), next, html };
});
