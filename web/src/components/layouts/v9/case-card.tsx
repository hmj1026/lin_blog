import Link from "next/link";
import { mobileFrame } from "@/components/mobile-frame";
import type { FeaturedCaseView } from "@/lib/server/storefront";
import { ANONYMOUS_CASE_LABEL } from "@/modules/posts/client";
import { ContentImage } from "./image-loader";

/** 首頁與列表共用，沒有封面或內文圖片時只顯示文字。 */
export function CaseCard({ item, priority }: { item: FeaturedCaseView; priority: boolean }) {
  const { href, title, excerpt, image, imageMobile, imageAlt, info } = item;
  return (
    <Link href={href as never} className={`v9-case ${image ? "is-pic" : ""}`}>
      <div>
        {info && <span className="v9-tag">{[info.industry?.name, info.brandName ?? ANONYMOUS_CASE_LABEL].filter(Boolean).join("｜")}</span>}
        <h3>{title}</h3>
        <p className="v9-text">{excerpt}</p>
        {info && info.metrics.length > 0 && (
          <ul className="v9-nums" aria-label="成果指標">
            {info.metrics.map(({ name, value }, index) => (
              // 短數值不拆成兩行（例如「4.41 萬」）；長的才允許換行
              <li key={index}><b className={value.length <= 8 ? "is-short" : undefined}>{value}</b><span>{name}</span></li>
            ))}
          </ul>
        )}
      </div>
      {image && <div {...mobileFrame(imageMobile)} className="v9-chart"><ContentImage src={image} mobile={imageMobile} alt={imageAlt} fill priority={priority} sizes="(max-width: 860px) 100vw, 624px" /></div>}
    </Link>
  );
}
