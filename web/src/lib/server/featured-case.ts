import "server-only";
import { coverAltText } from "@/lib/frontend/post";
import { postsQueries } from "@/lib/server-queries";
import { casePath } from "@/lib/utils/url";
import { isReadablePost } from "@/modules/posts";
import { SAMPLE_TITLE_MARKER, type PublicCaseInfo } from "@/modules/posts/client";

export type FeaturedCaseView = {
  href: string; title: string; excerpt: string;
  /** 沒有封面時為 null，卡片只呈現文字。 */
  image: string | null; imageAlt: string;
  /** 已過濾的公開案例資料。 */
  info: PublicCaseInfo | null;
};

/** 首頁要顯示的精選案例；未指定、案例頁關閉、已下架或仍是範例時回傳 null，不改用其他案例。 */
export async function readFeaturedCase(caseId: string, showCases: boolean): Promise<FeaturedCaseView | null> {
  if (!caseId || !showCases) return null;
  const [post] = await postsQueries.listPublishedPosts({ ids: [caseId], type: "CASE" });
  if (!post || post.title.includes(SAMPLE_TITLE_MARKER)) return null;
  return {
    href: casePath(post.slug), title: post.title, excerpt: post.excerpt,
    image: post.coverImage, imageAlt: coverAltText(post), info: post.caseInfo ?? null,
  };
}

/** 後台說明指定的案例為何不顯示；可以顯示時回傳 null。不帶案例標題，沒有文章權限的人也看得到。 */
export async function describeFeaturedCaseProblem(caseId: string): Promise<string | null> {
  if (!caseId) return null;
  const post = await postsQueries.getPostById(caseId);
  if (!post) return "指定的案例已刪除";
  if (post.type !== "CASE") return "指定的內容已改為文章";
  if (!isReadablePost(post, { allowDraft: false })) return "指定的案例尚未公開（草稿、排程或已下架）";
  if (post.title.includes(SAMPLE_TITLE_MARKER)) return `指定的案例標題仍含「${SAMPLE_TITLE_MARKER}」`;
  return null;
}
