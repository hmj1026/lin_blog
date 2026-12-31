import Image from "next/image";
import Link from "next/link";
import type { FrontendPost } from "@/lib/frontend/post";
import { skipsImageOptimizer } from "@/lib/frontend/site-identity";
import { casePath } from "@/lib/utils/url";
import { ANONYMOUS_CASE_LABEL, type PublicCaseInfo } from "@/modules/posts/client";

/** 案例列表卡片：只接受過濾後的案例資料；指標只顯示名稱與數值。 */
export function CaseCard({ post, info }: { post: FrontendPost; info: PublicCaseInfo | null }) {
  return (
    <Link
      href={casePath(post.slug)}
      className="group flex flex-col gap-3 rounded-2xl border border-line bg-white p-5 shadow-card transition hover:-translate-y-1 hover:shadow-soft dark:bg-base-100 dark:border-base-200"
    >
      {post.showHero ? <div className="relative aspect-video overflow-hidden rounded-xl bg-base-50 dark:bg-base-200">
        <Image src={post.hero} alt={post.heroAlt} fill className="object-contain" sizes="(max-width: 768px) 100vw, 50vw"
          unoptimized={skipsImageOptimizer(post.hero)} />
      </div> : null}
      {info ? (
        <p className="flex flex-wrap gap-2 text-xs font-semibold text-accent-600">
          {info.industry ? <span>{info.industry.name}</span> : null}
          <span>{info.brandName ?? ANONYMOUS_CASE_LABEL}</span>
        </p>
      ) : null}
      <h3 className="font-display text-xl leading-snug text-primary dark:text-white">{post.title}</h3>
      <p className="line-clamp-3 text-sm text-base-300">{post.excerpt}</p>
      {info?.metrics.length ? (
        <ul aria-label="成果指標" className="grid grid-cols-2 gap-3 border-t border-line pt-3 sm:grid-cols-3">
          {info.metrics.map((metric, index) => (
            <li key={index} className="min-w-0 break-words">
              <span className="block font-display text-2xl text-primary dark:text-amber-100">{metric.value}</span>
              <span className="block text-xs text-base-300">{metric.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {post.tags.length ? (
        <div className="mt-auto flex flex-wrap gap-2">
          {post.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-base-50 px-3 py-1 text-xs font-medium text-base-300 dark:bg-base-200">{tag}</span>
          ))}
        </div>
      ) : null}
    </Link>
  );
}
