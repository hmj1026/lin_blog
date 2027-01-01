import "server-only";
import { cache } from "react";
import { logger } from "@/lib/logger";
import { prepareForRender } from "@/lib/content-pipeline";
import { postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { contentPath } from "@/lib/utils/url";
import { isReadablePost } from "@/modules/posts";
import { toolPublicQueries } from "@/modules/tools";
import { toPublicTool } from "@/modules/tools/domain/public-view";

function parse(row: Parameters<typeof toPublicTool>[0]) {
  const tool = toPublicTool(row);
  if (!tool) logger.error("tools.invalid_content", { code: "INVALID_TOOL" });
  return tool;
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
  let next: { href: string; label: string } | null = null;
  if (tool.content.next.type === "services") {
    if ((await sitePagesQueries.getServices()).published) next = { href: "/services", label: "服務項目" };
  } else if (tool.content.next.type === "post") {
    const post = await postsQueries.getPostById(tool.content.next.postId);
    if (post && isReadablePost(post, { allowDraft: false })) {
      const showCase = post.type !== "CASE" || ((await siteSettingsQueries.getDefault())?.showCases ?? true);
      if (showCase) next = { href: contentPath(post.slug, post.type), label: post.title };
    }
  }
  const html = tool.kind === "ARTICLE" ? prepareForRender(tool.content.html, false).html : null;
  return { tool, next, html };
});
