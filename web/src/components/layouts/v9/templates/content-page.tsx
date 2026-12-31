import Link from "next/link";
import type { ContentPageProps } from "@/components/templates/types";
import { splitContent } from "@/lib/utils/split-content";
import { CaseCard } from "../case-card";
import { ContentImage } from "../image-loader";
import { RawHtmlPostFrame } from "./post-loader";
import { Sections } from "./sections";

/** V9 的關於我與合作邀約。 */
export function V9ContentPage({
  kind, title, content, showRawHtmlToc, previewing, hideTitle, excerpt, portrait, portraitAlt, featuredCase,
}: ContentPageProps) {
  const heading = <h1 className={hideTitle ? "sr-only" : undefined}>{title}</h1>;
  const parts = content.strategy === "inline" ? splitContent(content.html) : null;

  return (
    <article data-testid={`${kind}-page`} data-flush-bottom>
      {hideTitle && !excerpt && !portrait ? heading : (
        <div className={portrait ? "v9-abh is-pic" : "v9-abh"}>
          <div>
            {heading}
            {excerpt && <p className="v9-text">{excerpt}</p>}
          </div>
          {portrait && (
            <div className="v9-portrait">
              <ContentImage src={portrait} alt={portraitAlt ?? ""} fill sizes="(max-width: 640px) 100vw, 50vw" priority />
            </div>
          )}
        </div>
      )}

      {content.strategy === "iframe" ? (
        <RawHtmlPostFrame html={String(content.rawHtml)} tocItems={content.tocItems}
          showRawHtmlToc={showRawHtmlToc} navigationDisabled={previewing} />
      ) : parts && <Sections lead={parts.lead} sections={parts.sections} />}

      {/* 案例頁關閉時沒有 featuredCase，整段與列表連結一起不顯示 */}
      {featuredCase && (
        <section aria-labelledby="about-case" className="v9-section is-cream">
          <div className="v9-head">
            <h2 id="about-case">代表案例</h2>
            <Link href="/cases" className="v9-more"><span>所有案例 →</span></Link>
          </div>
          <CaseCard item={featuredCase} priority={false} />
        </section>
      )}
    </article>
  );
}
