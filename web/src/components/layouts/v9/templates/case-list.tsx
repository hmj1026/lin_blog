import { Pagination } from "@/components/pagination";
import type { CaseListProps } from "@/components/templates/case-list";
import { casePath } from "@/lib/utils/url";
import { CaseCard } from "../case-card";
import { Filters } from "../filters";
import { PageHeader } from "../page-header";

export function V9CaseList({ cases, industries, activeSlug, pagination, headerImage }: CaseListProps) {
  return (
    <div data-flush-bottom>
      <PageHeader title="實戰案例" description="遇到什麼問題、做了哪些事、結果如何。" placement="cases-header" image={headerImage} />
      <section className="v9-section v9-list">
        {industries.length > 1 && <Filters label="依產業篩選" items={[
          { name: "全部", href: "/cases", active: !activeSlug },
          ...industries.map(({ slug, name }) => ({
            name, href: `/cases?industry=${encodeURIComponent(slug)}`, active: slug === activeSlug,
          })),
        ]} />}
        <h2 className="sr-only">案例列表</h2>
        {cases.map(({ post, info }, index) => (
          <CaseCard key={post.slug} priority={!headerImage?.image && index === 0} item={{
            href: casePath(post.slug), title: post.title, excerpt: post.excerpt,
            image: post.showHero ? post.hero : null, imageMobile: post.heroMobile, imageAlt: post.heroAlt, info,
          }} />
        ))}
        {!pagination.total && <p>案例整理中，敬請期待。</p>}
        <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl="/cases"
          queryParams={activeSlug ? { industry: activeSlug } : {}} />
      </section>
    </div>
  );
}
