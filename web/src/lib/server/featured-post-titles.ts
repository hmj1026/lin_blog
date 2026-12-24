import "server-only";

/** 沒有文章管理權限的人不應從精選清單得知未公開文章的標題。 */
export function hideUnreadableTitles<T extends { title: string; readable: boolean }>(posts: T[], canReadAll: boolean): T[] {
  return canReadAll ? posts : posts.map((post) => (post.readable ? post : { ...post, title: "未公開的文章" }));
}
