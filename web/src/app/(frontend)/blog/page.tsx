import type { Metadata } from "next";
import { readPublicSettings } from "@/lib/frontend/public-settings";
import { getTemplate } from "@/components/templates";
import { PostListTemplate } from "@/components/templates/post-list";
import { toFrontendPost } from "@/lib/frontend/post";
import { toTemplatePost } from "@/lib/frontend/template-post";
import { getPageImage } from "@/lib/server/page-image";
import { postsQueries } from "@/lib/server-queries";

// 讀取 searchParams（category/tag/page）→ Next 強制 per-request 動態渲染，ISR 無法快取（見 fix-perf-caching）
export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;

type BlogPageProps = {
  searchParams?: Promise<{
    category?: string;
    tag?: string;
    page?: string;
  }>;
};

const EMPTY_RESULT = { data: [], pagination: { page: 1, pageSize: PAGE_SIZE, total: 0, totalPages: 0 } };

/** 解析網址參數。分類先比對 slug 再比對名稱，讓以名稱組成的舊網址繼續有效。 */
async function readFilters(searchParams: BlogPageProps["searchParams"]) {
  const params = await searchParams;
  // Next.js 已對 searchParams 完成 URL decode；再呼叫 decodeURIComponent 會對
  // 含 %（如「100%」）的值拋 URIError 使整頁 500，故直接使用原值。
  const requested = params?.category || undefined;
  const activeTag = params?.tag || undefined;
  const currentPage = Math.max(1, Number(params?.page) || 1);
  // 生活文章改由 /life 瀏覽
  const categories = await postsQueries.listActiveCategories({ purpose: "PROFESSIONAL" });
  const activeCategory = requested
    ? categories.find(({ slug }) => slug === requested) ?? categories.find(({ name }) => name === requested)
    : undefined;
  return { activeCategory, unknownCategory: Boolean(requested && !activeCategory), activeTag, currentPage };
}

/** 以名稱開啟時不轉址，canonical 指向以 slug 組成的網址。 */
export async function generateMetadata({ searchParams }: BlogPageProps): Promise<Metadata> {
  const { activeCategory, unknownCategory, activeTag, currentPage } = await readFilters(searchParams);
  if (unknownCategory) return {};
  const query = new URLSearchParams();
  if (activeCategory) query.set("category", activeCategory.slug);
  if (activeTag) query.set("tag", activeTag);
  if (currentPage > 1) query.set("page", String(currentPage));
  return { alternates: { canonical: query.size ? `/blog?${query}` : "/blog" } };
}

export default async function BlogPage({ searchParams }: BlogPageProps) {
  const { activeCategory, unknownCategory, activeTag, currentPage } = await readFilters(searchParams);

  // 篩選與分類數只列有公開文章的分類；以網址開啟空分類仍由上面的完整清單辨認
  const [listed, tagRows, paginatedResult] = await Promise.all([
    postsQueries.listActiveCategories({ purpose: "PROFESSIONAL", withPublicPosts: true }),
    postsQueries.listActiveTags({ professionalOnly: true }),
    unknownCategory ? EMPTY_RESULT : postsQueries.listPublishedPostsPaginated({
      page: currentPage,
      pageSize: PAGE_SIZE,
      categorySlug: activeCategory?.slug,
      tag: activeTag,
      purpose: "PROFESSIONAL",
    }),
  ]);

  // 目前分類沒有公開文章時仍列出，讓人看得出正在篩選什麼；分類數不受影響
  const chips = activeCategory && !listed.some(({ id }) => id === activeCategory.id) ? [...listed, activeCategory] : listed;
  const tags = Array.from(new Set(tagRows.map((t) => t.name)));
  const settings = await readPublicSettings();
  const filtered = paginatedResult.data.map((post) => toTemplatePost(toFrontendPost(post, settings)));
  const { pagination } = paginatedResult;

  // 構建分頁的 query params
  const paginationQueryParams: Record<string, string> = {};
  if (activeCategory) paginationQueryParams.category = activeCategory.slug;
  if (activeTag) paginationQueryParams.tag = activeTag;

  const PostList = await getTemplate("postList", PostListTemplate);
  return (
    <PostList
      kind="blog"
      posts={filtered}
      pagination={pagination}
      categoryCount={listed.length}
      chips={chips}
      tags={tags}
      activeCategory={activeCategory}
      unknownCategory={unknownCategory}
      activeTag={activeTag}
      paginationQueryParams={paginationQueryParams}
      headerImage={await getPageImage("blog-header")}
    />
  );
}
