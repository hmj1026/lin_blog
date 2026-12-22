import { notFound } from "next/navigation";
import Link from "next/link";
import { PostCard } from "@/components/post-card";
import { toFrontendPost } from "@/lib/frontend/post";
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
  const filtered = filteredRaw.map((post) => toFrontendPost(post, settings));

  return (
    <div className="space-y-12">
      <section className="section-shell space-y-3 pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">Tag</p>
        <h1 className="font-display text-4xl text-primary">#{tagRow.name}</h1>
        <p className="text-base text-base-300 dark:text-base-600">標記「{tagRow.name}」的所有文章。</p>
        <Link href="/blog" className="text-sm font-semibold text-accent-600 hover:text-accent-500">
          返回部落格
        </Link>
      </section>

      <section className="section-shell space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          {filtered.map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </div>
        {filtered.length === 0 && (
          <p className="rounded-2xl border border-line bg-white p-6 text-center text-base text-base-300 dark:bg-base-100 dark:text-base-600">
            這個標籤目前沒有文章。
          </p>
        )}
      </section>
    </div>
  );
}
