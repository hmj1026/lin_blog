import { createPostAuthoringUseCases } from "./post-authoring.use-cases";
import { createTaxonomyUseCases } from "./taxonomy.use-cases";
import type { CategoryRepository, PostRepository, PostVersionRepository, TagRepository } from "./ports";

export type PostsUseCases = ReturnType<typeof createPostsUseCases>;

export function createPostsUseCases(deps: {
  posts: PostRepository;
  versions: PostVersionRepository;
  categories: CategoryRepository;
  tags: TagRepository;
}) {
  return {
    ...createPostAuthoringUseCases(deps),
    ...createTaxonomyUseCases(deps),
  };
}
