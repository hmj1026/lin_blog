import type { FeaturedCaseView } from "@/lib/server/storefront";
import { ANONYMOUS_CASE_LABEL } from "@/modules/posts/client";

/** 首頁精選案例的文字部分，編輯風與筆記風共用；只呈現過濾後的公開資料。 */
export function HomeCaseText({ item, titleClass }: { item: FeaturedCaseView; titleClass: string }) {
  const { info } = item;
  return (
    <div className="min-w-0 space-y-3">
      {info ? (
        <p className="flex flex-wrap gap-x-3 text-sm text-base-300">
          {info.industry ? <span>{info.industry.name}</span> : null}
          <span>{info.brandName ?? ANONYMOUS_CASE_LABEL}</span>
        </p>
      ) : null}
      <h3 className={`text-balance break-words leading-snug text-primary underline-offset-4 group-hover:underline ${titleClass}`}>{item.title}</h3>
      <p className="break-words text-sm text-base-600">{item.excerpt}</p>
      {info?.metrics.length ? (
        <ul aria-label="成果指標" className="flex flex-wrap gap-x-8 gap-y-3">
          {info.metrics.map((metric, index) => (
            <li key={index} className="min-w-0 break-words">
              <span className="block text-2xl font-semibold text-primary">{metric.value}</span>
              <span className="block text-xs text-base-300">{metric.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
