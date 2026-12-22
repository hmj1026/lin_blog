import { notFound } from "next/navigation";
import { Pagination } from "@/components/pagination";
import { PostCard } from "@/components/post-card";
import { toFrontendPost } from "@/lib/frontend/post";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "實戰案例",
  description: "從實際專案看策略、設計與執行過程，了解團隊如何解決問題。",
};

export default async function CasesPage({ searchParams }: { searchParams?: Promise<{ page?: string }> }) {
  const page = Math.max(1, Number((await searchParams)?.page) || 1);
  const { data, pagination } = await postsQueries.listPublishedPostsPaginated({
    page, pageSize: 10, type: "CASE",
  });
  if (!pagination.total) return notFound();
  const settings = await siteSettingsQueries.getDefault();

  return (
    <section className="section-shell space-y-6 py-12">
      <h1 className="font-display text-4xl text-primary dark:text-amber-100">實戰案例</h1>
      <h2 className="sr-only">案例列表</h2>
      <div className="grid gap-6 md:grid-cols-2">
        {data.map(post => <PostCard key={post.slug} post={toFrontendPost(post, settings)} />)}
      </div>
      {pagination.totalPages > 1 && (
        <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl="/cases" />
      )}
    </section>
  );
}
