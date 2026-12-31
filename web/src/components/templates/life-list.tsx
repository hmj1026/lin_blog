import Link from "next/link";
import { Pagination } from "@/components/pagination";
import { PostCard } from "@/components/post-card";
import type { TemplatePost } from "@/lib/frontend/template-post";
import { lifePath } from "@/lib/utils/url";

export type LifeListProps = {
  title: string;
  /** 總覽頁為 undefined。 */
  category: { slug: string; name: string } | undefined;
  /** 篩選列的分類；含目前選取但沒有公開文章的分類。 */
  categories: { slug: string; name: string }[];
  posts: TemplatePost[];
  pagination: { page: number; totalPages: number };
};

export function LifeList({ title, category, categories, posts, pagination }: LifeListProps) {
  const filters = [{ slug: undefined, name: "全部" }, ...categories];

  return (
    <div className="space-y-12">
      <section className="section-shell space-y-4 pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">Life</p>
        <h1 className="font-display text-4xl text-primary">{category?.name ?? title}</h1>
        <nav aria-label="生活分類" className="flex flex-wrap gap-2">
          {filters.map(({ slug, name }) => {
            const active = slug === category?.slug;
            return (
              <Link
                key={slug ?? ""}
                href={lifePath(slug) as never}
                aria-current={active ? "page" : undefined}
                className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${active ? "border-accent-600 bg-accent-600 text-white" : "border-line text-primary hover:border-primary/40"}`}
              >
                {name}
              </Link>
            );
          })}
        </nav>
      </section>

      <section className="section-shell space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          {posts.map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </div>
        {posts.length === 0 && (
          <p className="rounded-2xl border border-line bg-white p-6 text-center text-base text-base-300 dark:bg-base-100 dark:text-base-600">
            內容整理中，敬請期待。
          </p>
        )}
        {pagination.totalPages > 1 && (
          <div className="pt-6">
            <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl={lifePath(category?.slug)} />
          </div>
        )}
      </section>
    </div>
  );
}
