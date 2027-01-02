/** posts use cases 測試共用的 repository 替身。 */
import { vi } from "vitest";
import { createPostsUseCases } from "@/modules/posts/application/use-cases";

/** 建立一組全新的 repository 替身與接上它們的 use cases。 */
export function createPostsFixture() {
  const posts = {
    listFeaturedPostMetadata: vi.fn(),
    listPublished: vi.fn(),
    listPublishedPaginated: vi.fn(),
    listForAdmin: vi.fn(),
    listPublishedForSitemap: vi.fn(),
    listUsedSlugs: vi.fn(),
    listPublishedWithFormerSlugs: vi.fn(),
    listPublishedForAnalysis: vi.fn(),
    getBySlug: vi.fn(),
    getById: vi.fn(),
    listSameCategory: vi.fn(),
    listRelated: vi.fn(),
    create: vi.fn(),
    setFeatured: vi.fn(),
    updateWithVersion: vi.fn(),
    softDelete: vi.fn(),
    restore: vi.fn(),
    batchAction: vi.fn(),
    publishDueScheduled: vi.fn(),
    listForExport: vi.fn(),
    listPublicIndustries: vi.fn(),
    findIndustryIdBySlug: vi.fn(),
    isFormerCaseSlug: vi.fn(),
    countPublishedUncategorized: vi.fn(),
  };
  posts.create.mockResolvedValue({ id: "new" });
  const versions = {
    listByPostId: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
  };
  const categories = {
    listActive: vi.fn(),
    listAll: vi.fn(),
    getBySlug: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    softDelete: vi.fn(),
    restore: vi.fn(),
    merge: vi.fn(),
    undoMerge: vi.fn(),
    countPostsByCategory: vi.fn(),
  };
  const tags = {
    listActive: vi.fn(),
    listAll: vi.fn(),
    findBySlugOrName: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    softDelete: vi.fn(),
    restore: vi.fn(),
    merge: vi.fn(),
    undoMerge: vi.fn(),
  };

  const useCases = createPostsUseCases({
    posts,
    versions,
    categories,
    tags,
  });

  return { posts, versions, categories, tags, useCases };
}
