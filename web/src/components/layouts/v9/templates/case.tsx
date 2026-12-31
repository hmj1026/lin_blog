import Link from "next/link";
import type { CaseTemplateProps } from "@/components/templates/types";
import { splitContent } from "@/lib/utils/split-content";
import { ANONYMOUS_CASE_LABEL } from "@/modules/posts/client";
import { PageHeader } from "../page-header";
import { ArticleExtras } from "./article-extras";
import { RawHtmlPostFrame, ReadingProgress } from "./post-loader";
import { Sections } from "./sections";

/** V9 的案例頁：標題、成果數字、第一張圖、依 H2 分段的內文、資料期間。 */
export function V9Case({ post, content, discovery, shareUrl, caseStudy }: CaseTemplateProps) {
  const { info, contactHref } = caseStudy;
  const cover = info?.ownCover ? info.cover : null;
  // 公開指標的期間都相同、也沒有另一個案例資料期間時，只在文末列一次
  const shared = info?.metrics.every(({ period }) => period === info.metrics[0].period) ? info.metrics[0]?.period : undefined;
  const listOnce = Boolean(shared) && (!info?.period || info.period === shared);
  const period = info?.period || (listOnce ? shared : null);
  const parts = content.strategy === "inline" ? splitContent(content.html, { extractFigure: true }) : null;

  return (
    <div data-flush-bottom>
      <ReadingProgress />
      <article>
        <PageHeader
          eyebrow={[info?.industry?.name, info?.brandName ?? ANONYMOUS_CASE_LABEL].filter(Boolean).join("｜")}
          title={post.title}
          description={post.excerpt}
          image={cover ? { ...cover, focus: { x: 50, y: 50 } } : undefined}
        />

        {info && info.metrics.length > 0 && (
          <ul className="v9-nums v9-case-nums" aria-label="成果指標">
            {info.metrics.map((metric, index) => (
              <li key={index}>
                <b>{metric.value}</b>
                <span>{metric.name}</span>
                {!listOnce && metric.period && <small>統計期間：{metric.period}</small>}
                {metric.basis && <small>口徑：{metric.basis}</small>}
              </li>
            ))}
          </ul>
        )}

        {content.strategy === "iframe" ? (
          <RawHtmlPostFrame html={String(content.rawHtml)} tocItems={content.tocItems} showRawHtmlToc={post.showRawHtmlToc} />
        ) : parts && (
          <>
            {parts.figure && (
              <div className="v9-case-figure wysiwyg"
                dangerouslySetInnerHTML={{ __html: (parts.figure.headingHtml ?? "") + parts.figure.html }} />
            )}
            <Sections lead={parts.lead} sections={parts.sections} />
          </>
        )}

        {(period || contactHref) && (
          <div className="v9-case-end">
            {period && <p className="v9-tag">資料期間：{period}</p>}
            {contactHref && <Link href={contactHref as never} className="v9-btn is-main">合作聯絡</Link>}
          </div>
        )}
        <ArticleExtras title={post.title} shareUrl={shareUrl} tags={post.tags} linked={false} />
        <div className="v9-discovery">{discovery.grid}</div>
      </article>
    </div>
  );
}
