import { SAMPLE_TITLE_MARKER } from "@/modules/posts/client";

type Candidate = { type: string; title: string };
type Readable<T> = (post: T, options: { allowDraft: false }) => boolean;

/** 由文章模組判斷公開狀態。原因不可帶出標題，沒有文章權限的人也看得到。 */
export function describeFeaturedCaseIneligibility<T extends Candidate>(post: T | null, isReadable: Readable<T>): string | null {
  if (!post) return "指定的案例已刪除";
  if (post.type !== "CASE") return "指定的內容已改為文章";
  if (!isReadable(post, { allowDraft: false })) return "指定的案例尚未公開（草稿、排程或已下架）";
  if (post.title.includes(SAMPLE_TITLE_MARKER)) return `指定的案例標題仍含「${SAMPLE_TITLE_MARKER}」`;
  return null;
}

export function isEligibleFeaturedCase<T extends Candidate>(post: T, isReadable: Readable<T>): boolean {
  return describeFeaturedCaseIneligibility(post, isReadable) === null;
}
