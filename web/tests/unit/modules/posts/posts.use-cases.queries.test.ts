import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

describe("posts use cases", () => {
  const { posts, versions, categories, tags, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getReadablePostBySlug() hides drafts unless allowDraft", async () => {
    posts.getBySlug.mockResolvedValue({
      id: "1",
      slug: "s",
      title: "t",
      excerpt: "e",
      content: "<p></p>",
      coverImage: null,
      readingTime: null,
      featured: false,
      status: "DRAFT",
      publishedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      author: null,
      categories: [],
      tags: [],
    });

    const denied = await useCases.getReadablePostBySlug({ slug: "s", allowDraft: false });
    expect(denied).toBeNull();

    const allowed = await useCases.getReadablePostBySlug({ slug: "s", allowDraft: true });
    expect(allowed?.id).toBe("1");
  });

  it("listRelatedPublishedPosts() calls repo with ids and take=3", async () => {
    posts.listRelated.mockResolvedValue([]);
    await useCases.listRelatedPublishedPosts({
      post: { slug: "p", categories: [{ id: "c1" }, { id: "c2" }], tags: [{ id: "t1" }] },
    });

    expect(posts.listRelated).toHaveBeenCalledWith({
      excludeSlug: "p",
      categoryIds: ["c1", "c2"],
      tagIds: ["t1"],
      take: 3,
    });
  });

  it("listActiveCategories() calls repo", async () => {
    categories.listActive.mockResolvedValue([{ id: "c1", name: "策略", slug: "strategy" }]);
    const result = await useCases.listActiveCategories();
    expect(categories.listActive).toHaveBeenCalled();
    expect(result).toHaveLength(1);
  });

  it("listActiveTags() calls repo", async () => {
    tags.listActive.mockResolvedValue([{ id: "t1", name: "設計", slug: "design" }]);
    const result = await useCases.listActiveTags();
    expect(tags.listActive).toHaveBeenCalled();
    expect(result).toHaveLength(1);
  });

  it("count methods delegate to repo", async () => {
    posts.countPublished.mockResolvedValue(10);
    posts.countActive.mockResolvedValue(15);
    categories.countActive.mockResolvedValue(3);
    tags.countActive.mockResolvedValue(5);

    expect(await useCases.countPublishedPosts()).toBe(10);
    expect(await useCases.countActivePosts()).toBe(15);
    expect(await useCases.countActiveCategories()).toBe(3);
    expect(await useCases.countActiveTags()).toBe(5);
  });

  describe("query methods", () => {
    it("listPublishedPostsPaginated calls repo with params", async () => {
      posts.listPublishedPaginated.mockResolvedValue({ posts: [], total: 0 });
      await useCases.listPublishedPostsPaginated({ page: 1, pageSize: 10 });
      expect(posts.listPublishedPaginated).toHaveBeenCalled();
    });

    it("searchPosts calls repo", async () => {
      posts.search.mockResolvedValue([]);
      await useCases.searchPosts({ query: "test" });
      expect(posts.search).toHaveBeenCalledWith({ query: "test", take: undefined });
    });

    it("listAdminPosts calls repo", async () => {
      posts.listForAdmin.mockResolvedValue([]);
      const params = { deleted: false, sort: "updated-desc" as const, page: 1, pageSize: 20 };
      await useCases.listAdminPosts(params);
      expect(posts.listForAdmin).toHaveBeenCalledWith(params);
    });

    it("listPublishedForSitemap calls repo", async () => {
      posts.listPublishedForSitemap.mockResolvedValue([]);
      await useCases.listPublishedForSitemap();
      expect(posts.listPublishedForSitemap).toHaveBeenCalled();
    });

    it("getPostBySlug calls repo", async () => {
      posts.getBySlug.mockResolvedValue({ id: "1" });
      await useCases.getPostBySlug("test-slug");
      expect(posts.getBySlug).toHaveBeenCalledWith("test-slug");
    });

    it("getPostById calls repo", async () => {
      posts.getById.mockResolvedValue({ id: "1" });
      await useCases.getPostById("id1");
      expect(posts.getById).toHaveBeenCalledWith("id1");
    });

    it("listAllCategories calls repo", async () => {
      categories.listAll.mockResolvedValue([]);
      await useCases.listAllCategories();
      expect(categories.listAll).toHaveBeenCalled();
    });

    it("getCategoryBySlug calls repo", async () => {
      categories.getBySlug.mockResolvedValue({ id: "c1" });
      await useCases.getCategoryBySlug("test");
      expect(categories.getBySlug).toHaveBeenCalledWith("test");
    });

    it("listAllTags calls repo", async () => {
      tags.listAll.mockResolvedValue([]);
      await useCases.listAllTags();
      expect(tags.listAll).toHaveBeenCalled();
    });

    it("findTagsBySlugOrName calls repo", async () => {
      tags.findBySlugOrName.mockResolvedValue([]);
      await useCases.findTagsBySlugOrName("test");
      expect(tags.findBySlugOrName).toHaveBeenCalledWith("test");
    });

    it("listPostVersions calls repo", async () => {
      versions.listByPostId.mockResolvedValue([]);
      await useCases.listPostVersions("p1");
      expect(versions.listByPostId).toHaveBeenCalledWith("p1");
    });

    it("getPostVersion calls repo", async () => {
      versions.getById.mockResolvedValue({ id: "v1" });
      await useCases.getPostVersion("p1", "v1");
      expect(versions.getById).toHaveBeenCalledWith({ postId: "p1", versionId: "v1" });
    });
  });
});
