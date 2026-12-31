import { ContentImage } from "@/components/content-image";
import { InlineToc } from "@/components/inline-toc";
import { RawHtmlPostFrame } from "@/components/raw-html-post-frame";
import type { ContentPageProps } from "@/components/templates/types";

export function SiteContentPage({
  kind, title, content, showRawHtmlToc, previewing, hideTitle, excerpt, portrait, portraitAlt,
}: ContentPageProps) {
  const { tocItems } = content;

  return (
    <article className={hideTitle ? "pt-4" : "space-y-16"} data-testid={`${kind}-page`}>
      {hideTitle ? <h1 className="sr-only">{title}</h1> : (
        <header className="bg-white/70 dark:bg-[#2a2320]/60">
          <div className="section-shell py-12">
            <h1 className="font-display text-4xl leading-tight text-primary dark:text-amber-100">
              {title}
            </h1>
          </div>
        </header>
      )}

      {(excerpt || portrait) && (
        <section className={`section-shell flex flex-col gap-8 sm:flex-row sm:items-center ${hideTitle ? "pb-12" : ""}`}>
          {/* 不限比例：寬高只是載入前的預留空間，載入後依原圖完整顯示 */}
          {portrait && (
            <ContentImage src={portrait} alt={portraitAlt ?? ""} width={320} height={320} sizes="320px" priority
              className="h-auto w-full max-w-80 rounded-3xl" />
          )}
          {excerpt && (
            <p className="min-w-0 whitespace-pre-line text-lg leading-relaxed text-base-300 dark:text-base-600">{excerpt}</p>
          )}
        </section>
      )}

      {content.strategy === "iframe" ? (
        <RawHtmlPostFrame
          html={String(content.rawHtml)}
          tocItems={tocItems}
          showRawHtmlToc={showRawHtmlToc}
          navigationDisabled={previewing}
        />
      ) : (
        <section className="section-shell">
          <div className="wysiwyg rounded-3xl border border-line bg-white p-8 shadow-card dark:bg-base-100">
            <InlineToc items={tocItems} />
            <div dangerouslySetInnerHTML={{ __html: content.html }} />
          </div>
        </section>
      )}
    </article>
  );
}
