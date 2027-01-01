import { ContentImage } from "@/components/content-image";
import { mobileFrame } from "@/components/mobile-frame";
import Link from "next/link";
import { AuthorChip } from "@/components/author-chip";
import { Badge } from "@/components/ui/badge";
import { PostCard } from "@/components/post-card";
import { CaseSummary } from "@/components/case-summary";
import { InlineToc } from "@/components/inline-toc";
import { ReadingProgress } from "@/components/reading-progress";
import { ShareButtons } from "@/components/share-buttons";
import { RawHtmlPostFrame } from "@/components/raw-html-post-frame";
import type { CaseTemplateProps, PostTemplateProps } from "@/components/templates/types";
import { tagPath } from "@/lib/utils/url";

/** 標籤頁只列文章，案例的標籤只顯示文字，避免連到沒有內容的頁面。 */
function TagChip({ tag, linked }: { tag: string; linked: boolean }) {
  const className = "rounded-full border border-line px-3 py-1 text-xs font-semibold text-primary";
  if (!linked) return <span className={className}>#{tag}</span>;
  return <Link href={tagPath(tag)} className={`${className} transition hover:border-primary/40`}>#{tag}</Link>;
}

/** 文章與案例共用；案例多傳 caseStudy。 */
export function PostDetail({ post, content, related, discovery, shareUrl, caseStudy }: PostTemplateProps & Partial<Pick<CaseTemplateProps, "caseStudy">>) {
  const isCase = caseStudy !== undefined;
  const { tocItems } = content;
  const isRawHtmlPost = content.strategy === "iframe";

  return (
    <>
      <ReadingProgress />
      {/* 最後一個區塊在桌面隱藏；間距加在後一個區塊上方，隱藏時才不會留下空白 */}
      <article className="[&>*+*]:mt-16">
        <header className="bg-white/70 dark:bg-[#2a2320]/60">
          <div className={`section-shell grid gap-8 py-12 lg:items-center ${post.showHero ? "lg:grid-cols-[1.1fr_0.9fr]" : ""}`}>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-xs text-base-300 dark:text-amber-200/60">
                <Badge variant="accent">{isCase ? "實戰案例" : post.category}</Badge>
                <span>{post.date}</span>
                <span aria-hidden>•</span>
                <span>{post.readingTime}</span>
              </div>
              <h1 className="font-display text-4xl leading-tight text-primary dark:text-amber-100">{post.title}</h1>
              <p className="text-lg text-base-300 dark:text-amber-200/60">{post.excerpt}</p>
              <AuthorChip author={post.author} />
            </div>
            {post.showHero ? <div {...mobileFrame(post.heroMobile)} className={`overflow-hidden rounded-3xl border border-line shadow-card dark:border-[#4a403a] dark:shadow-lg ${isCase ? "aspect-video" : ""}`}>
              <ContentImage
                src={post.hero}
                mobile={post.heroMobile}
                alt={post.heroAlt}
                width={900}
                height={520}
                sizes="(min-width: 1024px) 480px, 100vw"
                className={isCase ? "size-full object-contain" : "h-auto w-full"}
                priority
              />
            </div> : null}
          </div>
        </header>

        {caseStudy?.info ? <CaseSummary info={caseStudy.info} contactHref={caseStudy.contactHref} /> : null}

        {content.strategy === "iframe" ? (
          <>
            {/* 原始 HTML 文章：內容階段採 viewport gutter 寬版外框，不建立固定側欄，
                讓 iframe 取得接近 layout viewport 的可用寬度（見 RawHtmlPostFrame 內部的
                系統目錄 section-shell + 寬版 iframe 分層）。 */}
            <RawHtmlPostFrame
              html={String(content.rawHtml)}
              tocItems={tocItems}
              showRawHtmlToc={post.showRawHtmlToc}
            />

            {/* 站台附屬模組（分享、標籤）移到 iframe 後方，改用標準 section-shell，
                不再與 iframe 爭用橫向空間。 */}
            <section className="section-shell space-y-6">
              <div className="rounded-2xl border border-line bg-white p-6 shadow-card dark:bg-base-100">
                <h3 className="mb-3 font-semibold text-primary">分享此文</h3>
                <ShareButtons url={shareUrl} title={post.title} />
              </div>

              <div className="rounded-2xl border border-line bg-white p-6 shadow-card dark:bg-base-100">
                <h3 className="font-semibold text-primary">標籤</h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {post.tags.map((tag) => <TagChip key={tag} tag={tag} linked={!isCase} />)}
                </div>
              </div>
            </section>

            {/* 探索模組（搜尋／訂閱／熱門／最新）：寬版 iframe 之後以站台控制的
                responsive grid 呈現，不進入雙欄容器、不限縮 iframe 寬度（design.md D1）。 */}
            {discovery.grid}
          </>
        ) : (
          <section className="section-shell grid gap-12 lg:grid-cols-[1fr_280px]">
            <div className="wysiwyg rounded-3xl border border-line bg-white p-8 shadow-card dark:bg-base-100">
              {/* 內嵌目錄索引區塊（唯一 ToC：導覽 + active section 高亮） */}
              <InlineToc items={tocItems} />
              {/* 文章內容 */}
              <div dangerouslySetInnerHTML={{ __html: content.html }} />
            </div>
            <aside className="space-y-6">
              {/* 探索模組（搜尋／訂閱／熱門／最新）：桌面版右側欄主要內容，
                  sticky 避開站台 header（design.md D1）；窄螢幕改由下方的
                  stacked 版面顯示，此處只在 lg 以上斷點呈現。 */}
              {discovery.sidebar}

              {/* 分享按鈕 */}
              <div className="rounded-2xl border border-line bg-white p-6 shadow-card dark:bg-base-100">
                <h3 className="mb-3 font-semibold text-primary">分享此文</h3>
                <ShareButtons url={shareUrl} title={post.title} />
              </div>

              {/* 標籤 */}
              <div className="rounded-2xl border border-line bg-white p-6 shadow-card dark:bg-base-100">
                <h3 className="font-semibold text-primary">標籤</h3>
                <div className="mt-3 flex flex-wrap gap-2">
                  {post.tags.map((tag) => <TagChip key={tag} tag={tag} linked={!isCase} />)}
                </div>
              </div>
            </aside>
          </section>
        )}

        {!isRawHtmlPost && (
          // 窄螢幕（lg 以下）：探索模組移至文章內容後方、延伸閱讀之前，只在 lg 以下顯示。
          discovery.stacked
        )}

        {related.length > 0 && (
          <section className="section-shell space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl text-primary">延伸閱讀</h2>
              <Link
                href="/blog"
                className="inline-flex items-center gap-1.5 rounded-full border border-accent-600/30 bg-accent-600/5 px-4 py-2 text-sm font-semibold text-accent-600 transition hover:border-accent-600 hover:bg-accent-600 hover:text-white dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:border-amber-500 dark:hover:bg-amber-500 dark:hover:text-stone-900"
              >
                查看全部
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                </svg>
              </Link>
            </div>
            <div className="grid gap-6 md:grid-cols-3">
              {related.map((item) => (
                <PostCard key={item.slug} post={item} />
              ))}
            </div>
          </section>
        )}
      </article>
    </>
  );
}
