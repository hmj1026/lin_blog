type Relation = { id: string; name: string };

/** 版本除了標題、摘要與內文外的欄位。slug 只供查看，還原時不套用，避免既有網址失效。 */
export type PostVersionSnapshot = {
  slug: string;
  coverImage: string | null;
  /** 此欄位加入前建立的版本沒有。 */
  coverImageAlt?: string | null;
  readingTime: string | null;
  featured: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  categories: Relation[];
  tags: Relation[];
};

type VersionedPost = PostVersionSnapshot & {
  title: string;
  excerpt: string;
  content: string;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
};

const relations = (items: Relation[]) => items.map(({ id, name }) => ({ id, name }));

/** 把目前的文章保存成一個版本；更新、還原與匯入覆寫共用，避免漏存欄位。 */
export function toPostVersion(post: VersionedPost) {
  const { title, excerpt, content, allowRawHtml, showRawHtmlToc } = post;
  const { slug, coverImage, coverImageAlt, readingTime, featured, seoTitle, seoDescription, ogImage } = post;
  const snapshot: PostVersionSnapshot = {
    slug, coverImage, coverImageAlt, readingTime, featured, seoTitle, seoDescription, ogImage,
    categories: relations(post.categories), tags: relations(post.tags),
  };
  return { title, excerpt, content, allowRawHtml, showRawHtmlToc, snapshot };
}
