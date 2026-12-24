import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseMarkdown, serializePostToMarkdown } from "@/lib/posts/markdown-archive";
import { toPostVersion } from "@/modules/posts/domain/post-version";
import { createPostsFixture } from "./posts.use-cases.fixtures";

const base = { slug: "p", title: "文章", excerpt: "摘要", content: "<p>內文</p>", coverImage: "/images/a.png" };
const post = {
  ...base, id: "1", coverImageAlt: "目前", readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false,
  status: "DRAFT" as const, publishedAt: null, seoTitle: null, seoDescription: null, ogImage: null,
  updatedAt: new Date(0), deletedAt: null, categories: [], tags: [],
};
const snapshot = {
  slug: "p", coverImage: "/images/a.png", readingTime: null, featured: false, seoTitle: null, seoDescription: null,
  ogImage: null, categories: [], tags: [],
};

describe("封面替代文字", () => {
  const { posts, versions, categories, tags, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
    posts.getById.mockResolvedValue(post);
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: new Date() });
    categories.listActive.mockResolvedValue([]);
    tags.listActive.mockResolvedValue([]);
  });

  it.each([
    ["  山景  ", "山景"],
    ["", null],
    ["   ", null],
    [null, null],
  ])("建立時 %j 存為 %j", async (input, expected) => {
    await useCases.createPost({ ...base, coverImageAlt: input });

    expect(posts.create).toHaveBeenCalledWith(expect.objectContaining({ coverImageAlt: expected }));
  });

  it("超過 120 字時拒絕寫入", async () => {
    await expect(useCases.createPost({ ...base, coverImageAlt: "字".repeat(121) })).rejects.toThrow("封面替代文字最多 120 字");
    expect(posts.create).not.toHaveBeenCalled();
  });

  it("更新時寫入新文字，版本保存舊文字", async () => {
    await useCases.updatePostWithVersion("1", { ...base, coverImageAlt: "新的" });

    const [{ update, version }] = posts.updateWithVersion.mock.calls[0];
    expect(update.coverImageAlt).toBe("新的");
    expect(version.snapshot.coverImageAlt).toBe("目前");
    expect(toPostVersion(post).snapshot.coverImageAlt).toBe("目前");
  });

  it.each([
    ["版本有文字", { ...snapshot, coverImageAlt: "版本" }, "版本"],
    ["版本清空過", { ...snapshot, coverImageAlt: null }, null],
    ["舊版本且封面沒換", snapshot, "目前"],
    ["舊版本且封面換過", { ...snapshot, coverImage: "/images/old.png" }, null],
    ["沒有快照的版本", null, "目前"],
  ])("還原：%s", async (_name, saved, expected) => {
    versions.getById.mockResolvedValue({
      title: "舊", excerpt: "舊", content: "<p>舊</p>", allowRawHtml: false, showRawHtmlToc: false, snapshot: saved,
    });

    await useCases.restorePostVersion("1", "v1");

    expect(posts.updateWithVersion.mock.calls[0][0].update.coverImageAlt).toBe(expected);
  });

  it("匯入新增保留封面替代文字，舊匯出檔沒有欄位時為 null", async () => {
    posts.getBySlug.mockResolvedValue(null);
    const current = parseMarkdown(serializePostToMarkdown({ ...base, coverImageAlt: "山景" }));
    const legacy = parseMarkdown(serializePostToMarkdown(base));

    await useCases.importPosts({ posts: [current, legacy], mode: "overwrite" });

    expect(posts.create.mock.calls.map(([call]) => call.coverImageAlt)).toEqual(["山景", null]);
  });

  it.each([
    ["檔案有文字", { coverImageAlt: "山景" }, "山景"],
    ["檔案明確清空", { coverImageAlt: null }, null],
    ["舊匯出檔且封面沒換", {}, "目前"],
    ["舊匯出檔且封面換過", { coverImage: "/images/new.png" }, null],
    ["舊匯出檔且沒有封面", { coverImage: undefined }, null],
  ])("匯入覆寫：%s", async (_name, patch, expected) => {
    posts.getBySlug.mockResolvedValue(post);

    await useCases.importPosts({ posts: [{ ...base, ...patch }], mode: "overwrite" });

    expect(posts.updateWithVersion.mock.calls[0][0].update.coverImageAlt).toBe(expected);
  });
});
