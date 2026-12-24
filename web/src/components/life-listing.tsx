import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Pagination } from "@/components/pagination";
import { PostCard } from "@/components/post-card";
import { toFrontendPost } from "@/lib/frontend/post";
import { readPublicSettings } from "@/lib/frontend/public-settings";
import { postsQueries } from "@/lib/server-queries";
import { lifePath } from "@/lib/utils/url";

const PAGE_SIZE = 10;
const TITLE = "生活文章";

export type LifeSearchParams = Promise<{ page?: string }> | undefined;

const readPage = async (searchParams: LifeSearchParams) => Math.max(1, Number((await searchParams)?.page) || 1);

const listPosts = (page: number, categorySlug?: string) =>
  postsQueries.listPublishedPostsPaginated({ page, pageSize: PAGE_SIZE, purpose: "LIFE", ...(categorySlug ? { categorySlug } : {}) });

/** 不存在、已隱藏或屬於專業用途的分類一律 404。 */
async function requireLifeCategory(rawSlug: string) {
  const category = await postsQueries.getCategoryBySlug(decodeURIComponent(rawSlug));
  if (category?.purpose !== "LIFE") notFound();
  return category;
}

/** 生活總覽與分類頁的 metadata；沒有文章時要求搜尋引擎不要收錄。 */
export async function lifeMetadata(searchParams: LifeSearchParams, rawSlug?: string): Promise<Metadata> {
  const category = rawSlug === undefined ? undefined : await requireLifeCategory(rawSlug);
  // 超出頁碼時查詢會改給最後一頁，canonical 跟著實際頁碼
  const { pagination } = await listPosts(await readPage(searchParams), category?.slug);
  const path = lifePath(category?.slug);
  return {
    title: category ? `${category.name}｜${TITLE}` : TITLE,
    description: category?.description || `工作之外的日常紀錄與生活靈感${category ? `：${category.name}` : ""}。`,
    alternates: { canonical: pagination.page > 1 ? `${path}?page=${pagination.page}` : path },
    ...(pagination.total === 0 ? { robots: { index: false } } : {}),
  };
}

export async function LifeListing({ searchParams, rawSlug }: { searchParams: LifeSearchParams; rawSlug?: string }) {
  const category = rawSlug === undefined ? undefined : await requireLifeCategory(rawSlug);
  const [categories, result, settings] = await Promise.all([
    postsQueries.listActiveCategories({ purpose: "LIFE", withPublicPosts: true }),
    listPosts(await readPage(searchParams), category?.slug),
    readPublicSettings(),
  ]);
  const posts = result.data.map((post) => toFrontendPost(post, settings));
  const { pagination } = result;
  // 目前分類沒有公開文章時仍列出並呈選取狀態
  const shown = category && !categories.some(({ slug }) => slug === category.slug) ? [...categories, category] : categories;
  const filters = [{ slug: undefined, name: "全部" }, ...shown];

  return (
    <div className="space-y-12">
      <section className="section-shell space-y-4 pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">Life</p>
        <h1 className="font-display text-4xl text-primary">{category?.name ?? TITLE}</h1>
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
