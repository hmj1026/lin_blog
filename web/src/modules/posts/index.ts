import { createPostsUseCases } from "./application/use-cases";
import { createIndustryUseCases } from "./application/industries";
import { createPostDraftUseCases } from "./application/post-draft.use-cases";
import { industryRepositoryPrisma } from "./infrastructure/prisma/industry.repository.prisma";
import { postRepositoryPrisma } from "./infrastructure/prisma/post.repository.prisma";
import { postDraftRepositoryPrisma } from "./infrastructure/prisma/post-draft.repository.prisma";
import { categoryRepositoryPrisma } from "./infrastructure/prisma/category.repository.prisma";
import { tagRepositoryPrisma } from "./infrastructure/prisma/tag.repository.prisma";
import { postVersionRepositoryPrisma } from "./infrastructure/prisma/post-version.repository.prisma";

export const postsUseCases = createPostsUseCases({
  posts: postRepositoryPrisma,
  versions: postVersionRepositoryPrisma,
  categories: categoryRepositoryPrisma,
  tags: tagRepositoryPrisma,
});

export const postDraftUseCases = createPostDraftUseCases({
  drafts: postDraftRepositoryPrisma,
  versions: postVersionRepositoryPrisma,
  categories: categoryRepositoryPrisma,
  tags: tagRepositoryPrisma,
});

export const industriesUseCases = createIndustryUseCases({ industries: industryRepositoryPrisma });

export { DuplicateTaxonomySlug } from "./application/taxonomy.use-cases";
export { readContentCovers } from "./infrastructure/prisma/content-covers";
export { resolveCaseCover } from "./domain/case-cover";
export { loadSlugRedirectSources } from "./infrastructure/prisma/slug-history";
export { buildSlugRedirects, resolveSlugRedirect, toRedirectLookup } from "./domain/slug-redirects";
export type { SlugRedirects } from "./domain/slug-redirects";
export { normalizeAdminPostListQuery } from "./application/admin-post-list-query";
export type { AdminPostListParams, AdminPostSort, PostDraftRecord } from "./application/ports";
export type { PostVersionSnapshot } from "./domain/post-version";
export type { CategoryPurpose, PostType, PublicationChange } from "./domain";
export { displayedPostStatus, isReadablePost, isVisibleCategory } from "./domain";
