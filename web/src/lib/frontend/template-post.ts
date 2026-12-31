import type { FrontendPost } from "@/lib/frontend/post";

/** 交給內頁範本與卡片的文章資料；不含未消毒的內文。 */
export type TemplatePost = Omit<FrontendPost, "content" | "allowRawHtml">;

/** 型別之外也實際移除欄位：傳給瀏覽器端元件的資料會整份寫進網頁。 */
export function toTemplatePost(view: FrontendPost): TemplatePost {
  const post: Partial<FrontendPost> = { ...view };
  delete post.content;
  delete post.allowRawHtml;
  return post as TemplatePost;
}
