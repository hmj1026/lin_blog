import { notFound } from "next/navigation";
import Link from "next/link";
import { PostCard } from "@/components/post-card";
import { toFrontendPost } from "@/lib/frontend/post";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { isVisibleCategory } from "@/modules/posts";

// ISR：60 秒重新驗證快取
export const revalidate = 60;

type CategoryPageProps = {
  params: Promise<{ category: string }>;
};

/** 回傳空陣列：build 不預先產生，首次請求後才快取（ADR-0008）。 */
export async function generateStaticParams() {
  return [];
}

/** 隱藏分類對訪客視同不存在。 */
async function findPublicCategory(slug: string) {
  const category = await postsQueries.getCategoryBySlug(slug);
  return category && isVisibleCategory(category) ? category : null;
}

/** 同時屬於生活分類的文章視為生活文章，專業分類頁不列。 */
function listCategoryPosts(categorySlug: string, purpose: string) {
  return postsQueries.listPublishedPosts({
    categorySlug, ...(purpose === "PROFESSIONAL" ? { purpose: "PROFESSIONAL" as const } : {}),
  });
}

/** 沒有公開文章的分類頁仍可開啟，但要求搜尋引擎不要收錄。 */
export async function generateMetadata({ params }: CategoryPageProps) {
  const decoded = decodeURIComponent((await params).category);
  const category = await findPublicCategory(decoded);
  if (!category) return {};
  const posts = await listCategoryPosts(decoded, category.purpose);
  return { title: category.name, ...(posts.length ? {} : { robots: { index: false } }) };
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { category } = await params;
  const decoded = decodeURIComponent(category);
  const categoryRow = await findPublicCategory(decoded);
  if (!categoryRow) return notFound();

  const filteredRaw = await listCategoryPosts(decoded, categoryRow.purpose);
  const settings = await siteSettingsQueries.getDefault();
  const filtered = filteredRaw.map((post) => toFrontendPost(post, settings));

  return (
    <div className="space-y-12">
      <section className="section-shell space-y-3 pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">Category</p>
        <h1 className="font-display text-4xl text-primary">{categoryRow.name}</h1>
        <p className="text-base text-base-300 dark:text-base-600">「{categoryRow.name}」分類的所有文章。</p>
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
            這個分類目前沒有文章。
          </p>
        )}
      </section>
    </div>
  );
}
