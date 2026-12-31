import { ContentImage } from "@/components/content-image";
import { InlineToc } from "@/components/inline-toc";
import { RawHtmlPostFrame } from "@/components/raw-html-post-frame";
import { prepareForRender } from "@/lib/content-pipeline";

type Props = {
  title: string;
  content: string | null;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  testId: string;
  /** 只由草稿預覽傳入：原始 HTML 內容的連結不導頁。 */
  previewing?: boolean;
  /** 不顯示標題區，標題只提供給搜尋引擎與輔助科技。 */
  hideTitle?: boolean;
  /** 摘要與圖片顯示在內文之前；皆留空時不輸出任何節點。 */
  excerpt?: string | null;
  portrait?: string | null;
  portraitAlt?: string | null;
};

export function SiteContentPage({
  title, content, allowRawHtml, showRawHtmlToc, testId, previewing, hideTitle, excerpt, portrait, portraitAlt,
}: Props) {
  const { html: contentHtml, tocItems, strategy } = prepareForRender(
    content ?? "",
    allowRawHtml,
    { lazyFirstImage: Boolean(portrait), sizes: "(min-width: 1152px) 1008px, calc(100vw - 48px)" }
  );
  const isRawHtml = strategy === "iframe";

  return (
    <article className={hideTitle ? "pt-4" : "space-y-16"} data-testid={testId}>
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

      {isRawHtml ? (
        <RawHtmlPostFrame
          html={contentHtml}
          tocItems={tocItems}
          showRawHtmlToc={showRawHtmlToc}
          navigationDisabled={previewing}
        />
      ) : (
        <section className="section-shell">
          <div className="wysiwyg rounded-3xl border border-line bg-white p-8 shadow-card dark:bg-base-100">
            <InlineToc items={tocItems} />
            <div dangerouslySetInnerHTML={{ __html: contentHtml }} />
          </div>
        </section>
      )}
    </article>
  );
}
