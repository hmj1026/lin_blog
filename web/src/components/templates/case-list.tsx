import Link from "next/link";
import { CaseCard } from "@/components/case-card";
import { Pagination } from "@/components/pagination";
import type { TemplatePost } from "@/lib/frontend/template-post";
import type { PublicCaseInfo } from "@/modules/posts/client";

export type CaseListProps = {
  headerImage?: import("@/modules/site-appearance/client").Placement;
  cases: { post: TemplatePost; info: PublicCaseInfo | null }[];
  industries: { name: string; slug: string }[];
  /** 目前篩選的產業；未篩選時為 undefined。 */
  activeSlug: string | undefined;
  pagination: { page: number; total: number; totalPages: number };
};

export function CaseListTemplate({ cases, industries, activeSlug, pagination }: CaseListProps) {
  return (
    <section className="section-shell space-y-6 py-12">
      <h1 className="font-display text-4xl text-primary dark:text-amber-100">實戰案例</h1>
      {pagination.total ? (
        <>
          {industries.length ? (
            <nav aria-label="依產業篩選" className="flex flex-wrap gap-2">
              <FilterLink label="全部" href="/cases" active={!activeSlug} />
              {industries.map(({ name, slug }) => (
                <FilterLink key={slug} label={name} href={`/cases?industry=${encodeURIComponent(slug)}`} active={activeSlug === slug} />
              ))}
            </nav>
          ) : null}
          <h2 className="sr-only">案例列表</h2>
          <div className="grid gap-6 md:grid-cols-2">
            {cases.map(({ post, info }) => <CaseCard key={post.slug} post={post} info={info} />)}
          </div>
          {pagination.totalPages > 1 && (
            <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl="/cases"
              queryParams={activeSlug ? { industry: activeSlug } : {}} />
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
