import Link from "next/link";
import { InlineToc } from "@/components/inline-toc";
import type { PostTemplateProps } from "@/components/templates/types";
import { DEFAULT_COVER } from "@/lib/frontend/post";
import { contentPath } from "@/lib/utils/url";
import { Cover } from "../cover";
import { ArticleExtras } from "./article-extras";
import { AuthorChip, RawHtmlPostFrame, ReadingProgress } from "./post-loader";

/** V9 的文章頁。`related` 由路由準備（V9 是同分類文章）。 */
export function V9Post({ post, content, related, discovery, shareUrl }: PostTemplateProps) {
  // 沒有封面的文章拿到的是預設圖，改用單欄
  const cover = post.showHero && post.hero !== DEFAULT_COVER ? post.hero : null;

  return (
    <div data-flush-bottom>
      <ReadingProgress />
      <article>
        <header className={cover ? "v9-post-head has-cover" : "v9-post-head"}>
          <div>
            <span className="v9-tag">{[post.category, post.date, post.readingTime].filter(Boolean).join("　")}</span>
            <h1>{post.title}</h1>
            {post.excerpt && <p className="v9-text">{post.excerpt}</p>}
            <AuthorChip author={post.author} />
          </div>
          {cover && <Cover post={{ title: post.title, image: cover, imageMobile: post.heroMobile, imageAlt: post.heroAlt }}
            sizes="(max-width: 640px) 100vw, 460px" priority />}
        </header>

        {content.strategy === "iframe" ? (
          <RawHtmlPostFrame html={String(content.rawHtml)} tocItems={content.tocItems} showRawHtmlToc={post.showRawHtmlToc} />
        ) : (
          <div className="v9-art wysiwyg">
            <InlineToc items={content.tocItems} />
            <div dangerouslySetInnerHTML={{ __html: content.html }} />
          </div>
        )}

        <ArticleExtras title={post.title} shareUrl={shareUrl} tags={post.tags} linked />

        {related.length > 0 && (
          <section className="v9-next">
            <h2>接著看</h2>
            <ul>
              {related.map((item) => (
                <li key={item.slug}>
                  <Link href={contentPath(item.slug, item.type)}>
                    <span>{item.date}</span>
                    <b>{item.title}</b>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="v9-discovery">{discovery.grid}</div>
      </article>
    </div>
  );
}
