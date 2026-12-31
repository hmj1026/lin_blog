import { notFound } from "next/navigation";
import { getTemplate } from "@/components/templates";
import { PostListTemplate } from "@/components/templates/post-list";
import { toFrontendPost } from "@/lib/frontend/post";
import { toTemplatePost } from "@/lib/frontend/template-post";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";

// ISR：60 秒重新驗證快取
export const revalidate = 60;

type TagPageProps = {
  params: Promise<{ tag: string }>;
};

/** 回傳空陣列：build 不預先產生，首次請求後才快取（ADR-0008）。 */
export async function generateStaticParams() {
  return [];
}

/** 網址可以是標籤的代稱或名稱。 */
async function findLiveTag(slugOrName: string) {
  const rows = await postsQueries.findTagsBySlugOrName(slugOrName);
  return rows.find((row) => row.deletedAt == null);
}

export async function generateMetadata({ params }: TagPageProps) {
  const tag = await findLiveTag(decodeURIComponent((await params).tag));
  return tag ? { title: `#${tag.name}` } : {};
}

export default async function TagPage({ params }: TagPageProps) {
  const { tag } = await params;
  const decoded = decodeURIComponent(tag);
  const tagRow = await findLiveTag(decoded);
  if (!tagRow) return notFound();

  const filteredRaw = await postsQueries.listPublishedPosts({ tag: decoded });
  const settings = await siteSettingsQueries.getDefault();
  const filtered = filteredRaw.map((post) => toTemplatePost(toFrontendPost(post, settings)));

  const PostList = await getTemplate("postList", PostListTemplate);
  return <PostList kind="tag" name={tagRow.name} posts={filtered} />;
}
