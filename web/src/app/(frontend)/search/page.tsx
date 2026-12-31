import { getActiveLayout } from "@/lib/server/storefront";
import { getTemplate } from "@/components/templates";
import { PostListTemplate } from "@/components/templates/post-list";
import { discoveryQueries } from "@/lib/server-queries";
import { parseSearchPage } from "@/modules/discovery/application/parse-search-page";

// 依查詢字串與頁碼動態渲染，output 隨 ?q/?page 變動，無法用 ISR 快取（見 fix-perf-caching spec Scenario 4）
export const dynamic = "force-dynamic";

type SearchPageProps = {
  searchParams?: Promise<{ q?: string; page?: string }>;
};

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  // Next.js 已對 searchParams 完成 URL decode；再呼叫 decodeURIComponent 會對
  // 含 %（如「100%」）的查詢拋 URIError 使整頁 500，故直接使用原值。
  const query = params?.q ?? "";
  const requestedPage = parseSearchPage(params?.page);

  const { layout } = await getActiveLayout();
  const result = await discoveryQueries.searchPublicPosts({
    query, page: requestedPage, ...(layout === "V9" && { includeTaxonomy: true }),
  });

  const PostList = await getTemplate("postList", PostListTemplate);
  return <PostList kind="search" query={query} result={result} />;
}
