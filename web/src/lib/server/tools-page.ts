import "server-only";
import { cache } from "react";
import { logger } from "@/lib/logger";
import { prepareForRender } from "@/lib/content-pipeline";
import { postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { contentPath } from "@/lib/utils/url";
import { isReadablePost } from "@/modules/posts";
import { toolPublicQueries } from "@/modules/tools";
import type { Tool } from "@/modules/tools/client";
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

export const listPublicTools = cache(async () => (await toolPublicQueries.list()).flatMap((row) => {
  const tool = parse(row);
  return tool ? [{ ...tool, id: row.id, publishedAt: row.publishedAt, updatedAt: row.updatedAt }] : [];
}));
/** 導覽與按鈕只需要知道 /tools 能不能開啟，不讀取工具內容。 */
export const hasPublishedTools = cache(() => toolPublicQueries.hasPublished());
export const getPublicTool = cache(async (slug: string) => {
  const row = await toolPublicQueries.getBySlug(slug);
  if (!row) return null;
  const tool = parse(row);
  return tool ? toolPageView(tool) : null;
});

/** 工具頁範本需要的資料；公開頁與後台預覽共用，下一步與內文清理的規則才一致。 */
export async function toolPageView<T extends Tool>(tool: T) {
  const next = await nextLink(tool.content.next);
  const html = tool.kind === "ARTICLE" ? prepareForRender(tool.content.html, false).html : null;
  return { tool, next, html };
}
