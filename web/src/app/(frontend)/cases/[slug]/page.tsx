import { notFound, redirect } from "next/navigation";
import { PostEssentials, postTemplateProps } from "@/components/post-page";
import { getTemplate } from "@/components/templates";
import { PostDetail } from "@/components/templates/post-detail";
import { toFrontendPost } from "@/lib/frontend/post";
import { canPreviewDraft } from "@/lib/server/draft-preview";
import { getPublishedPages } from "@/lib/server/storefront";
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

export default async function CasePage({ params }: PostPageProps) {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug);
  const allowDraft = await canPreviewDraft();
  const post = allowDraft ? await postsQueries.getPreviewPost(slug) : await postsQueries.getReadablePostBySlug({ slug, allowDraft });
  if (!post) return notFound();
  if (post.type !== "CASE") return redirect(contentPath(post.slug, post.type));

  const settings = await siteSettingsQueries.getDefault();
  // 案例頁關閉時訪客看不到；後台草稿預覽不受影響
  if (settings?.showCases === false && !allowDraft) return notFound();
  const pages = await getPublishedPages();
  const contactHref = pages.contact ? "/contact" : pages.collaboration ? "/collaboration" : null;
  const CaseTemplate = await getTemplate("case", PostDetail);
  const postView = toFrontendPost(post, settings);
  return (
    <PostEssentials post={post} postView={postView} allowDraft={allowDraft}>
      <CaseTemplate {...postTemplateProps(post, postView)} caseStudy={{ info: post.caseInfo ?? null, contactHref }} />
    </PostEssentials>
  );
}
