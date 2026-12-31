import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

describe("posts use cases", () => {
  const { posts, versions, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("公開中的文章不直接還原，交由未發布的變更處理", async () => {
    posts.getById.mockResolvedValue({ slug: "post", status: "PUBLISHED", type: "ARTICLE", publishedAt: null, deletedAt: null });
    versions.getById.mockResolvedValue({ title: "舊版", excerpt: "摘要", content: "內文", allowRawHtml: false });
    expect(await useCases.restorePostVersion("1", "2")).toEqual({ ok: false, error: "public" });
    expect(posts.updateWithVersion).not.toHaveBeenCalled();
  });

  it("排程中的文章不可還原成清理後空白的版本", async () => {
    posts.getById.mockResolvedValue({ slug: "post", status: "SCHEDULED", type: "ARTICLE" });
    versions.getById.mockResolvedValue({ title: "舊版", excerpt: "摘要", content: "<script>文字</script>", allowRawHtml: true });
    await expect(useCases.restorePostVersion("1", "2")).rejects.toMatchObject({ code: "PUBLISH_CONTENT" });
  });

  it("updatePostWithVersion() saves current version before update", async () => {
    posts.getById.mockResolvedValue({
      id: "1",
      slug: "s",
      title: "old",
      excerpt: "e",
      content: "<p>old</p>",
      coverImage: null,
      readingTime: null,
      featured: false,
      status: "DRAFT",
      publishedAt: null,
      seoTitle: null,
      seoDescription: null,
      ogImage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      author: null,
      categories: [],
      tags: [],
    });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: new Date() });

    await useCases.updatePostWithVersion(
      "1",
      {
        slug: "s",
        title: "new",
        excerpt: "e2",
        content: `<p>new</p>`,
        status: "DRAFT",
        categoryIds: [],
        tagIds: [],
      },
      "editor-1"
    );

    // 快照當前版本 + 更新文章現在是單一原子操作 updateWithVersion。
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "1",
        version: expect.objectContaining({ title: "old", editorId: "editor-1" }),
        update: expect.objectContaining({ title: "new" }),
      })
    );
    // 版本快照與更新由同一交易負責，不另存快照或切換精選。
    expect(versions.create).not.toHaveBeenCalled();
    expect(posts.setFeatured).not.toHaveBeenCalled();
  });

  it.each([
    ["DRAFT", "DRAFT", false],
    ["DRAFT", "PUBLISHED", true],
  ] as const)("updatePostWithVersion() 由 %s 改為 %s 時回報 affectsPublic=%s", async (before, after, expected) => {
    posts.getById.mockResolvedValue({
      id: "1", slug: "s", title: "old", excerpt: "e", content: "<p>old</p>",
      allowRawHtml: false, showRawHtmlToc: false, status: before, updatedAt: new Date(), categories: [], tags: [],
    });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: new Date() });

    const result = await useCases.updatePostWithVersion(
      "1",
      { slug: "s", title: "new", excerpt: "e", content: "<p>new</p>", status: after, categoryIds: [], tagIds: [] },
      "editor-1"
    );

    expect(result).toMatchObject({ ok: true, affectsPublic: expected });
  });

  it("updatePostWithVersion() 拒絕公開中的文章，不寫入", async () => {
    posts.getById.mockResolvedValue({ id: "1", status: "PUBLISHED", publishedAt: null, updatedAt: new Date() });
    posts.updateWithVersion.mockClear();

    expect(await useCases.updatePostWithVersion("1", { slug: "s", title: "new", excerpt: "e", content: "c", status: "DRAFT" }, null))
      .toEqual({ ok: false, reason: "public", publishedAt: null });
    expect(posts.updateWithVersion).not.toHaveBeenCalled();
  });

  it("updatePostWithVersion() passes the loaded expectedUpdatedAt as the optimistic-lock token", async () => {
    const loadedAt = new Date("2026-01-01T00:00:00.000Z");
    posts.getById.mockResolvedValue({
      id: "1", slug: "s", title: "old", excerpt: "e", content: "<p>old</p>",
      coverImage: null, readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false,
      status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null,
      createdAt: new Date(), updatedAt: loadedAt, deletedAt: null, author: null, categories: [], tags: [],
    });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: new Date() });

    const clientToken = new Date("2025-12-31T00:00:00.000Z");
    await useCases.updatePostWithVersion(
      "1",
      { slug: "s", title: "new", excerpt: "e2", content: "<p>new</p>", status: "DRAFT", categoryIds: [], tagIds: [], expectedUpdatedAt: clientToken },
      "editor-1"
    );

    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: clientToken })
    );
  });

  it("updatePostWithVersion() surfaces a conflict result from the repository", async () => {
    posts.getById.mockResolvedValue({
      id: "1", slug: "s", title: "old", excerpt: "e", content: "<p>old</p>",
      coverImage: null, readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false,
      status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null,
      createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [],
    });
    posts.updateWithVersion.mockResolvedValue({ ok: false, reason: "conflict" });

    const result = await useCases.updatePostWithVersion(
      "1",
      { slug: "s", title: "new", excerpt: "e", content: "<p>new</p>", status: "DRAFT", categoryIds: [], tagIds: [] },
      "editor-1"
    );

    expect(result).toEqual({ ok: false, reason: "conflict" });
  });

  it("updatePostWithVersion() returns not-found when the post is missing", async () => {
    posts.getById.mockResolvedValue(null);
    const result = await useCases.updatePostWithVersion(
      "missing",
      { slug: "s", title: "new", excerpt: "e", content: "<p>new</p>", status: "DRAFT", categoryIds: [], tagIds: [] },
      "editor-1"
    );
    expect(result).toEqual({ ok: false, reason: "not-found" });
    expect(posts.updateWithVersion).not.toHaveBeenCalled();
  });

  it("restorePostVersion() writes the version's allowRawHtml back to the post", async () => {
    versions.getById.mockResolvedValue({ id: "v1", postId: "p1", title: "t", content: "c", excerpt: "e", allowRawHtml: true, createdAt: new Date() });
    posts.getById.mockResolvedValue({ id: "p1", slug: "s", title: "cur", excerpt: "e", content: "cur", coverImage: null, readingTime: null, featured: false, allowRawHtml: false, status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "p1", updatedAt: new Date() });
    await useCases.restorePostVersion("p1", "v1", "editor-1");
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ allowRawHtml: true }) })
    );
  });

  it("restorePostVersion() writes the version's showRawHtmlToc back to the post", async () => {
    versions.getById.mockResolvedValue({ id: "v1", postId: "p1", title: "t", content: "c", excerpt: "e", allowRawHtml: true, showRawHtmlToc: true, createdAt: new Date() });
    posts.getById.mockResolvedValue({ id: "p1", slug: "s", title: "cur", excerpt: "e", content: "cur", coverImage: null, readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false, status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "p1", updatedAt: new Date() });
    await useCases.restorePostVersion("p1", "v1", "editor-1");
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ showRawHtmlToc: true }) })
    );
  });

  it("restorePostVersion() backs up the CURRENT post's showRawHtmlToc before restoring", async () => {
    versions.getById.mockResolvedValue({ id: "v1", postId: "p1", title: "t", content: "c", excerpt: "e", allowRawHtml: false, showRawHtmlToc: false, createdAt: new Date() });
    posts.getById.mockResolvedValue({ id: "p1", slug: "s", title: "cur", excerpt: "e", content: "cur", coverImage: null, readingTime: null, featured: false, allowRawHtml: true, showRawHtmlToc: true, status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "p1", updatedAt: new Date() });
    await useCases.restorePostVersion("p1", "v1", "editor-1");
    // 當前文章（含 showRawHtmlToc: true）在同一 transaction 內被快照為 version。
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ version: expect.objectContaining({ showRawHtmlToc: true }) })
    );
  });

  it("restorePostVersion() normalizes showRawHtmlToc to false when the restored version's allowRawHtml is false", async () => {
    versions.getById.mockResolvedValue({ id: "v1", postId: "p1", title: "t", content: "c", excerpt: "e", allowRawHtml: false, showRawHtmlToc: true, createdAt: new Date() });
    posts.getById.mockResolvedValue({ id: "p1", slug: "s", title: "cur", excerpt: "e", content: "cur", coverImage: null, readingTime: null, featured: false, allowRawHtml: true, showRawHtmlToc: true, status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "p1", updatedAt: new Date() });
    await useCases.restorePostVersion("p1", "v1", "editor-1");
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ allowRawHtml: false, showRawHtmlToc: false }) })
    );
  });

  it("restorePostVersion() surfaces a conflict result from the repository", async () => {
    versions.getById.mockResolvedValue({ id: "v1", postId: "p1", title: "t", content: "c", excerpt: "e", allowRawHtml: false, showRawHtmlToc: false, createdAt: new Date() });
    posts.getById.mockResolvedValue({ id: "p1", slug: "s", title: "cur", excerpt: "e", content: "cur", coverImage: null, readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false, status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: false, reason: "conflict" });
    const result = await useCases.restorePostVersion("p1", "v1", "editor-1");
    expect(result).toEqual({ ok: false, error: "conflict" });
  });

  it("updatePostWithVersion() captures the current post's showRawHtmlToc in the pre-update version snapshot", async () => {
    posts.getById.mockResolvedValue({
      id: "1",
      slug: "s",
      title: "old",
      excerpt: "e",
      content: "<p>old</p>",
      coverImage: null,
      readingTime: null,
      featured: false,
      allowRawHtml: false,
      showRawHtmlToc: true,
      status: "DRAFT",
      publishedAt: null,
      seoTitle: null,
      seoDescription: null,
      ogImage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      author: null,
      categories: [],
      tags: [],
    });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: new Date() });

    await useCases.updatePostWithVersion(
      "1",
      {
        slug: "s",
        title: "new",
        excerpt: "e2",
        content: `<p>new</p>`,
        status: "DRAFT",
        categoryIds: [],
        tagIds: [],
      },
      "editor-1"
    );

    // 當前文章的 showRawHtmlToc: true 進入同一 transaction 的 version 快照。
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ version: expect.objectContaining({ showRawHtmlToc: true }) })
    );
  });

  it("restorePostVersion() updates post with version content", async () => {
    versions.getById.mockResolvedValue({
      id: "v1",
      postId: "p1",
      title: "old title",
      content: "old content",
      excerpt: "old excerpt",
      createdAt: new Date(),
    });
    posts.getById.mockResolvedValue({ id: "p1", slug: "s", title: "cur", excerpt: "e", content: "cur", coverImage: null, readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false, status: "DRAFT", publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, author: null, categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "p1", updatedAt: new Date() });

    await useCases.restorePostVersion("p1", "v1", "editor-1");

    expect(versions.getById).toHaveBeenCalledWith({ postId: "p1", versionId: "v1" });
    // 快照當前文章 + 還原到版本內容，於單一原子操作內完成（editorId 帶入 version 快照）。
    expect(posts.updateWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        version: expect.objectContaining({ editorId: "editor-1" }),
        update: expect.objectContaining({ title: "old title", content: "old content", excerpt: "old excerpt" }),
      })
    );
  });

  describe("restorePostVersion error handling", () => {
    it("returns error when version not found", async () => {
      versions.getById.mockResolvedValue(null);

      const result = await useCases.restorePostVersion("p1", "nonexistent", "editor-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("version-not-found");
      }
    });

    it("returns error when post not found", async () => {
      versions.getById.mockResolvedValue({ id: "v1", postId: "p1", title: "t", content: "c", excerpt: "e" });
      posts.getById.mockResolvedValue(null);

      const result = await useCases.restorePostVersion("p1", "v1", "editor-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("post-not-found");
      }
    });
  });
});
