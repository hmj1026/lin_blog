import type { PostWithRelations } from "./post";

type SearchSharingSource = Pick<PostWithRelations,
  "title" | "excerpt" | "coverImage" | "seoTitle" | "seoDescription" | "ogImage"
>;

export function resolveSearchSharing(post: SearchSharingSource) {
  return {
    title: post.seoTitle?.trim() ? post.seoTitle : post.title,
    description: post.seoDescription?.trim() ? post.seoDescription : post.excerpt,
    ogImage: post.ogImage?.trim() ? post.ogImage : post.coverImage?.trim() ? post.coverImage : null,
  };
}
