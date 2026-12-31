/**
 * 文章與案例路由共用的部分：範本拿到的資料在這裡準備，
 * 每套版型都必須有的結構化資料與瀏覽計數也在這裡輸出，自訂範本不會漏掉。
 */
import type { ReactNode } from "react";
import { StreamedPostDiscoveryPanel } from "@/components/discovery/streamed-post-discovery-panel";
import { renderContent } from "@/components/page-content";
import { PostViewTracker } from "@/components/post-view-tracker";
import type { PostTemplateProps } from "@/components/templates/types";
import type { FrontendPost } from "@/lib/frontend/post";
import { toTemplatePost } from "@/lib/frontend/template-post";
import { buildArticleJsonLd } from "@/lib/utils/seo";
import { contentPath, getSiteUrl } from "@/lib/utils/url";
import type { PostRecord } from "@/modules/posts/application/ports";

const postUrl = (post: PostRecord) => `${getSiteUrl()}${contentPath(post.slug, post.type)}`;

export function postTemplateProps(post: PostRecord, postView: FrontendPost, related: FrontendPost[] = []): PostTemplateProps {
  return {
    post: toTemplatePost(postView),
    content: renderContent(postView.content, postView.allowRawHtml, { lazyFirstImage: true }),
    related: related.map(toTemplatePost),
    discovery: {
      sidebar: <StreamedPostDiscoveryPanel variant="sidebar" />,
      stacked: <StreamedPostDiscoveryPanel variant="stacked" />,
      grid: <StreamedPostDiscoveryPanel variant="grid" />,
    },
    shareUrl: postUrl(post),
  };
}

export function PostEssentials({ post, postView, allowDraft, children }: {
  post: PostRecord;
  postView: FrontendPost;
  allowDraft: boolean;
  children: ReactNode;
}) {
  const analyticsSource: "frontend" | "preview" = allowDraft || post.status !== "PUBLISHED" ? "preview" : "frontend";
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify(buildArticleJsonLd({
          url: postUrl(post),
          title: postView.title,
          description: postView.excerpt,
          datePublished: post.publishedAt?.toISOString(),
          authorName: postView.author.name || undefined,
          image: postView.seo.ogImage ?? undefined,
        })).replace(/</g, "\\u003c"),
      }} />
      <PostViewTracker slug={post.slug} source={analyticsSource} />
      {children}
    </>
  );
}
