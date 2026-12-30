import { isReadablePost } from "@/modules/posts/domain/rules";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { canPreviewDraft } from "@/lib/server/draft-preview";
import { contentPath, getSiteUrl } from "@/lib/utils/url";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { toFrontendPost } from "./post";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug);
  const post = await postsQueries.getPostBySlug(slug);
  // 案例的草稿預覽（含案例頁關閉時）仍帶案例標題；只有預覽中的編輯者會走到這裡
  const allowDraft = post?.type === "CASE" && await canPreviewDraft();
  if (!post || !isReadablePost(post, { allowDraft })) {
    return { title: "文章不存在" };
  }
  const settings = await siteSettingsQueries.getDefault();
  if (post.type === "CASE" && settings?.showCases === false && !allowDraft) return { title: "文章不存在" };
  const postView = toFrontendPost(post, settings);

  const siteName = siteDisplayName(settings?.siteName);
  const siteUrl = getSiteUrl();
  const postUrl = `${siteUrl}${contentPath(postView.slug, postView.type)}`;
  const title = postView.seo.title;
  const description = postView.seo.description;
  const image = postView.seo.ogImage || `${siteUrl}/og-default.jpg`;

  return {
    title: `${title} | ${siteName}`,
    description,
    alternates: { canonical: postUrl },
    openGraph: {
      title,
      description,
      url: postUrl,
      type: "article",
      images: [{ url: image }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}
