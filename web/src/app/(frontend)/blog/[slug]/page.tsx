import { notFound, redirect } from "next/navigation";
import { PostEssentials, postTemplateProps } from "@/components/post-page";
import { getTemplate } from "@/components/templates";
import { PostDetail } from "@/components/templates/post-detail";
import { toFrontendPost } from "@/lib/frontend/post";
import { canPreviewDraft } from "@/lib/server/draft-preview";
import { getActiveLayout } from "@/lib/server/storefront";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { contentPath } from "@/lib/utils/url";

export { generateMetadata } from "@/lib/frontend/post-metadata";

// ISR：60 秒重新驗證快取，草稿預覽透過 draftMode 繞過快取（見 /api/preview）
export const revalidate = 60;

type PostPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

/** 回傳空陣列：build 不預先產生，首次請求後才快取（ADR-0008）。 */
export async function generateStaticParams() {
  return [];
}

export default async function PostPage({ params }: PostPageProps) {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug);
  const allowDraft = await canPreviewDraft();
  const post = allowDraft ? await postsQueries.getPreviewPost(slug) : await postsQueries.getReadablePostBySlug({ slug, allowDraft });
  if (!post) return notFound();
  if (post.type === "CASE") {
    // 案例頁關閉時直接 404，不轉到同樣 404 的案例網址
    if (!allowDraft && (await siteSettingsQueries.getDefault())?.showCases === false) return notFound();
    return redirect(contentPath(post.slug, post.type));
  }

  // V9 文末是「接著看」同分類文章；其他版型維持延伸閱讀的挑選方式
  const relatedRaw = (await getActiveLayout()).layout === "V9"
    ? await postsQueries.listSameCategoryPosts({ post, take: 3 })
    : await postsQueries.listRelatedPublishedPosts({ post });

  // 讀取失敗一律拋錯，回退內容不可進快取（ADR-0008）
  const settings = await siteSettingsQueries.getDefault();
  const postView = toFrontendPost(post, settings);
  const related = relatedRaw.map((post) => toFrontendPost(post, settings));
  const PostTemplate = await getTemplate("post", PostDetail);
  return (
    <PostEssentials post={post} postView={postView} allowDraft={allowDraft}>
      <PostTemplate {...postTemplateProps(post, postView, related)} />
    </PostEssentials>
  );
}
