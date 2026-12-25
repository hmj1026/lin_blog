import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseCard } from "@/components/case-card";
import { Pagination } from "@/components/pagination";
import { toFrontendPost } from "@/lib/frontend/post";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";

// 讀取 searchParams → 每次請求動態渲染
export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;
const MAX_PAGE = 10_000;
const MAX_FILTER_LENGTH = 80;

type CasesPageProps = { searchParams?: Promise<{ page?: string | string[]; industry?: string | string[] }> };

/** 只接受單一且長度合理的值；不存在的產業視為未篩選。 */
async function readCases(searchParams: CasesPageProps["searchParams"]) {
  const params = await searchParams;
  const settings = await siteSettingsQueries.getDefault();
  if (settings && settings.showCases === false) notFound();
  const requested = typeof params?.industry === "string" && params.industry.length <= MAX_FILTER_LENGTH ? params.industry : undefined;
  const page = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(params?.page)) || 1));
  const industries = await postsQueries.listPublicIndustries();
  const active = industries.find(({ slug }) => slug === requested);
  const result = await postsQueries.listPublishedPostsPaginated({ page, pageSize: PAGE_SIZE, type: "CASE", industrySlug: active?.slug });
  return { settings, industries, active, ...result };
}

export async function generateMetadata({ searchParams }: CasesPageProps): Promise<Metadata> {
  const { active, pagination } = await readCases(searchParams);
  // 篩選頁指向 /cases，避免重複收錄
  const canonical = !active && pagination.page > 1 ? `/cases?page=${pagination.page}` : "/cases";
  return {
    title: "實戰案例",
    description: "從實際專案看策略、設計與執行過程，了解團隊如何解決問題。",
    alternates: { canonical },
    ...(pagination.total ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function CasesPage({ searchParams }: CasesPageProps) {
  const { settings, industries, active, data, pagination } = await readCases(searchParams);

  return (
    <section className="section-shell space-y-6 py-12">
      <h1 className="font-display text-4xl text-primary dark:text-amber-100">實戰案例</h1>
      {pagination.total ? (
        <>
          {industries.length ? (
            <nav aria-label="依產業篩選" className="flex flex-wrap gap-2">
              <FilterLink label="全部" href="/cases" active={!active} />
              {industries.map(({ name, slug }) => (
                <FilterLink key={slug} label={name} href={`/cases?industry=${encodeURIComponent(slug)}`} active={active?.slug === slug} />
              ))}
            </nav>
          ) : null}
          <h2 className="sr-only">案例列表</h2>
          <div className="grid gap-6 md:grid-cols-2">
            {data.map((post) => <CaseCard key={post.slug} post={toFrontendPost(post, settings)} info={post.caseInfo ?? null} />)}
          </div>
          {pagination.totalPages > 1 && (
            <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl="/cases"
              queryParams={active ? { industry: active.slug } : {}} />
          )}
        </>
      ) : (
        <p className="rounded-2xl border border-line bg-white p-6 text-base text-base-300 dark:bg-base-100">案例整理中，敬請期待。</p>
      )}
    </section>
  );
}

function FilterLink({ label, href, active }: { label: string; href: string; active: boolean }) {
  return (
    <Link
      href={href as never}
      aria-current={active || undefined}
      className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold transition ${
        active ? "border-accent-600 bg-accent-600 text-white" : "border-line bg-white text-primary hover:border-primary/40 dark:bg-base-100"
      }`}
    >
      {label}
    </Link>
  );
}
