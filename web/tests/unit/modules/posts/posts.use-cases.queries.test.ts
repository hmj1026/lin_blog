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

  it("無分類時不查詢", async () => {
    expect(await useCases.listSameCategoryPosts({ post: { slug: "p", categories: [] }, take: 3 })).toEqual([]);
    expect(posts.listSameCategory).not.toHaveBeenCalled();
  });

  it("只用分類查詢，交由資料庫排除自己並限制篇數", async () => {
    const post = { slug: "p", categories: [{ id: "a" }, { id: "b" }], tags: [{ id: "t" }] };
    await useCases.listSameCategoryPosts({ post, take: 3 });
    expect(posts.listSameCategory).toHaveBeenCalledWith({ excludeSlug: "p", categoryIds: ["a", "b"], take: 3 });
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

  describe("query methods", () => {
    it("listPublishedPostsPaginated calls repo with params", async () => {
      posts.listPublishedPaginated.mockResolvedValue({ posts: [], total: 0 });
      await useCases.listPublishedPostsPaginated({ page: 1, pageSize: 10 });
      expect(posts.listPublishedPaginated).toHaveBeenCalled();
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
