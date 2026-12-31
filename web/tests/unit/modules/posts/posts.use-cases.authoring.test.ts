import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

describe("posts use cases", () => {
  const { posts, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
    posts.getById.mockResolvedValue({ id: "1", slug: "test", status: "DRAFT", updatedAt: new Date(), categories: [], tags: [] });
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: new Date() });
  });

  it("無文字時省略查詢，長代稱會避開截短後的尾碼", async () => {
    expect(await useCases.suggestSlug("!?")).toBe("");
    expect(posts.listUsedSlugs).not.toHaveBeenCalled();
    const base = "文".repeat(80);
    posts.listUsedSlugs.mockResolvedValue([base, "文".repeat(78) + "-2"]);
    expect(await useCases.suggestSlug(base)).toBe("文".repeat(78) + "-3");
    expect("文".repeat(78).startsWith(posts.listUsedSlugs.mock.calls[0][0])).toBe(true);
  });

  it("發布時新增、更新與匯入一起列出標題、代稱與內容問題", async () => {
    const post = { title: "【待補】", slug: "a%", excerpt: "摘要", content: "<p></p>", status: "PUBLISHED" as const };
    const error = { code: "PUBLISH_TITLE", message: expect.stringMatching(/標題.*代稱.*內容/) };
    await expect(useCases.createPost(post)).rejects.toMatchObject(error);
    await expect(useCases.updatePostWithVersion("1", post)).rejects.toMatchObject(error);
    posts.getBySlug.mockResolvedValue(null);
    expect((await useCases.importPosts({ posts: [post] })).errors[0]).toMatch(/標題.*代稱.*內容/);
  });

  it("新草稿、改名與匯入新增拒絕新禁字，原代稱可沿用", async () => {
    const post = { title: "文章", slug: "a b%", excerpt: "摘要", content: "內容" };
    posts.getById.mockResolvedValue({ id: "1", slug: "a b%", status: "DRAFT", categories: [], tags: [] });
    await expect(useCases.createPost(post)).rejects.toMatchObject({ code: "PUBLISH_SLUG" });
    await expect(useCases.updatePostWithVersion("1", { ...post, slug: "a b" })).rejects.toMatchObject({ code: "PUBLISH_SLUG" });
    await useCases.updatePostWithVersion("1", { ...post, slug: " A B% " });
    expect(posts.updateWithVersion).toHaveBeenCalledTimes(1);
    posts.getBySlug.mockResolvedValue(null);
    const result = await useCases.importPosts({ posts: [post] });
    expect(result.errors[0]).toContain("空白");
    expect(posts.create).not.toHaveBeenCalled();
  });

  it("新增與更新均拒絕清理後空白的公開內容，草稿可儲存", async () => {
    const post = { title: "文章", slug: "post", excerpt: "摘要", content: "<script>文字</script>", status: "PUBLISHED" as const };
    await expect(useCases.createPost(post)).rejects.toMatchObject({ code: "PUBLISH_CONTENT" });
    await expect(useCases.updatePostWithVersion("1", { ...post, status: "SCHEDULED" })).rejects.toMatchObject({ code: "PUBLISH_CONTENT" });
    await useCases.createPost({ ...post, status: "DRAFT" });
    expect(posts.create).toHaveBeenCalledTimes(1);
  });

  it("createPost() sanitizes HTML content", async () => {
    posts.create.mockResolvedValue({ id: "1" });
    await useCases.createPost({
      slug: "slug-1",
      title: "Title",
      excerpt: "Excerpt",
      content: `<p>Hello</p><script>alert("x")</script>`,
      status: "DRAFT",
      categoryIds: [],
      tagIds: [],
    });

    const call = posts.create.mock.calls[0]?.[0];
    expect(call?.content).toContain("<p>Hello</p>");
    expect(call?.content).not.toContain("<script");
  });

  it.each([
    ["PUBLISHED", true], ["SCHEDULED", true], ["DRAFT", false],
  ] as const)("切換 %s 文章的精選時依寫入結果決定是否刷新公開頁", async (status, affectsPublic) => {
    posts.setFeatured.mockResolvedValue(status);
    await expect(useCases.setPostFeatured("1", false)).resolves.toEqual({ affectsPublic });
    expect(posts.setFeatured).toHaveBeenCalledWith("1", false);
    expect(posts.getById).not.toHaveBeenCalled();
    expect(posts.updateWithVersion).not.toHaveBeenCalled();
  });

  it("切換精選時找不到文章則回傳 null", async () => {
    posts.setFeatured.mockResolvedValue(null);
    await expect(useCases.setPostFeatured("1", true)).resolves.toBeNull();
  });

  it("removePost() calls softDelete", async () => {
    posts.softDelete.mockResolvedValue(undefined);
    await useCases.removePost("post-123");
    expect(posts.softDelete).toHaveBeenCalledWith("post-123");
  });

  it("batchPostAction() processes multiple posts", async () => {
    posts.batchAction.mockResolvedValue({ affected: 2 });
    const result = await useCases.batchPostAction({
      action: "publish",
      postIds: ["p1", "p2"],
    });
    expect(posts.batchAction).toHaveBeenCalledWith({
      action: "publish",
      postIds: ["p1", "p2"],
    });
    expect(result).toEqual({ affected: 2 });
  });

  it("updatePostWithVersion() sanitizes HTML and updates", async () => {
    await useCases.updatePostWithVersion("1", {
      slug: "test",
      title: "Test",
      excerpt: "test",
      content: `<p>Safe</p><script>bad</script>`,
      status: "PUBLISHED",
      categoryIds: [],
      tagIds: [],
      featured: true,
    });

    const { update } = posts.updateWithVersion.mock.calls[0][0];
    expect(update.content).not.toContain("<script");
    expect(update.featured).toBe(true);
  });

  it("createPost() uses relaxed sanitizer and passes allowRawHtml=true", async () => {
    posts.create.mockResolvedValue({ id: "1" });
    await useCases.createPost({
      slug: "raw", title: "T", excerpt: "E",
      content: `<div class="box" style="color:red"><style>.box{color:red}</style>hi</div>`,
      allowRawHtml: true, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.create.mock.calls[0]?.[0];
    expect(call?.allowRawHtml).toBe(true);
    expect(call?.content).toContain('class="box"');
    expect(call?.content).toContain("<style>");
  });

  it("updatePostWithVersion() re-sanitizes strictly when allowRawHtml=false (toggle off strips class/style)", async () => {
    await useCases.updatePostWithVersion("1", {
      slug: "s", title: "T", excerpt: "E",
      content: `<div class="box" style="color:red"><style>.box{}</style><p>hi</p></div>`,
      allowRawHtml: false, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const { update } = posts.updateWithVersion.mock.calls[0][0];
    expect(update.allowRawHtml).toBe(false);
    expect(update.content).not.toContain('class="box"');
    expect(update.content).not.toContain("<style>");
    expect(update.content).toContain("hi");
  });

  it("createPost() passes showRawHtmlToc through to the repository", async () => {
    posts.create.mockResolvedValue({ id: "1" });
    await useCases.createPost({
      slug: "toc-1", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      allowRawHtml: true,
      showRawHtmlToc: true, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.create.mock.calls[0]?.[0];
    expect(call?.showRawHtmlToc).toBe(true);
  });

  it("createPost() normalizes showRawHtmlToc to false when allowRawHtml is false", async () => {
    posts.create.mockResolvedValue({ id: "1" });
    await useCases.createPost({
      slug: "toc-norm-1", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      allowRawHtml: false,
      showRawHtmlToc: true, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.create.mock.calls[0]?.[0];
    expect(call?.showRawHtmlToc).toBe(false);
  });

  it("createPost() keeps showRawHtmlToc true when allowRawHtml is true", async () => {
    posts.create.mockResolvedValue({ id: "1" });
    await useCases.createPost({
      slug: "toc-norm-2", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      allowRawHtml: true,
      showRawHtmlToc: true, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.create.mock.calls[0]?.[0];
    expect(call?.showRawHtmlToc).toBe(true);
  });

  it("createPost() defaults showRawHtmlToc to false when omitted", async () => {
    posts.create.mockResolvedValue({ id: "1" });
    await useCases.createPost({
      slug: "toc-2", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.create.mock.calls[0]?.[0];
    expect(call?.showRawHtmlToc).toBe(false);
  });

  it("updatePostWithVersion() passes showRawHtmlToc through to the repository", async () => {
    await useCases.updatePostWithVersion("1", {
      slug: "s", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      allowRawHtml: true,
      showRawHtmlToc: true, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const { update } = posts.updateWithVersion.mock.calls[0][0];
    expect(update.showRawHtmlToc).toBe(true);
  });

  it("updatePostWithVersion() defaults showRawHtmlToc to false when omitted", async () => {
    await useCases.updatePostWithVersion("1", {
      slug: "s", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const { update } = posts.updateWithVersion.mock.calls[0][0];
    expect(update.showRawHtmlToc).toBe(false);
  });

  it("publishScheduledPosts() calls repo with date", async () => {
    posts.publishDueScheduled.mockResolvedValue({ count: 5 });
    const now = new Date();
    await useCases.publishScheduledPosts(now);
    expect(posts.publishDueScheduled).toHaveBeenCalledWith(now);
  });
});
