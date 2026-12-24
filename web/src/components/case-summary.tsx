import Link from "next/link";
import type { PublicCaseInfo } from "@/modules/posts/client";

/** 案例內頁的產業、公開指標與合作聯絡連結；只接受過濾後的資料。 */
export function CaseSummary({ info, contactHref }: { info: PublicCaseInfo; contactHref: string | null }) {
  const hasHeading = info.industry || info.brandName;
  if (!hasHeading && !info.metrics.length && !contactHref) return null;
  return (
    <section aria-label="案例摘要" className="section-shell">
      <div className="space-y-4 rounded-3xl border border-line bg-white p-6 shadow-card dark:bg-base-100">
        {hasHeading ? (
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {info.industry ? <Fact term="產業" value={info.industry.name} /> : null}
            {info.brandName ? <Fact term="品牌" value={info.brandName} /> : null}
          </dl>
        ) : null}
        {info.metrics.length ? (
          <ul aria-label="成果指標" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {info.metrics.map((metric, index) => (
              <li key={index} className="min-w-0 break-words rounded-2xl bg-base-50 p-4 dark:bg-base-200">
                <span className="block font-display text-3xl text-primary dark:text-amber-100">{metric.value}</span>
                <span className="block text-sm font-semibold text-primary dark:text-amber-100">{metric.name}</span>
                <span className="mt-2 block text-xs text-base-300">統計期間：{metric.period}</span>
                <span className="block text-xs text-base-300">口徑：{metric.basis}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {contactHref ? (
          <Link href={contactHref as never} className="inline-flex min-h-11 items-center rounded-full bg-accent-600 px-5 text-sm font-semibold text-white">
            合作聯絡
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-base-300">{term}</dt>
      <dd className="font-semibold text-primary dark:text-amber-100">{value}</dd>
    </div>
  );
}
