import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

describe("posts use cases", () => {
  const { posts, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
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

  it("updatePost() sanitizes HTML and updates", async () => {
    posts.update.mockResolvedValue({ id: "1" });
    await useCases.updatePost("1", {
      slug: "test",
      title: "Test",
      excerpt: "test",
      content: `<p>Safe</p><script>bad</script>`,
      status: "PUBLISHED",
      categoryIds: [],
      tagIds: [],
      featured: true,
    });

    const call = posts.update.mock.calls[0];
    expect(call?.[1]?.content).not.toContain("<script");
    expect(call?.[1]?.featured).toBe(true);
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

  it("updatePost() re-sanitizes strictly when allowRawHtml=false (toggle off strips class/style)", async () => {
    posts.update.mockResolvedValue({ id: "1" });
    await useCases.updatePost("1", {
      slug: "s", title: "T", excerpt: "E",
      content: `<div class="box" style="color:red"><style>.box{}</style><p>hi</p></div>`,
      allowRawHtml: false, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.update.mock.calls[0];
    expect(call?.[1]?.allowRawHtml).toBe(false);
    expect(call?.[1]?.content).not.toContain('class="box"');
    expect(call?.[1]?.content).not.toContain("<style>");
    expect(call?.[1]?.content).toContain("hi");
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

  it("updatePost() passes showRawHtmlToc through to the repository", async () => {
    posts.update.mockResolvedValue({ id: "1" });
    await useCases.updatePost("1", {
      slug: "s", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      allowRawHtml: true,
      showRawHtmlToc: true, status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.update.mock.calls[0];
    expect(call?.[1]?.showRawHtmlToc).toBe(true);
  });

  it("updatePost() defaults showRawHtmlToc to false when omitted", async () => {
    posts.update.mockResolvedValue({ id: "1" });
    await useCases.updatePost("1", {
      slug: "s", title: "T", excerpt: "E",
      content: `<p>hi</p>`,
      status: "DRAFT", categoryIds: [], tagIds: [],
    });
    const call = posts.update.mock.calls[0];
    expect(call?.[1]?.showRawHtmlToc).toBe(false);
  });

  it("publishScheduledPosts() calls repo with date", async () => {
    posts.publishDueScheduled.mockResolvedValue({ count: 5 });
    const now = new Date();
    await useCases.publishScheduledPosts(now);
    expect(posts.publishDueScheduled).toHaveBeenCalledWith(now);
  });
});
