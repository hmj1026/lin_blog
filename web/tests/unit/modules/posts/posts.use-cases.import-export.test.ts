import { serializePostToMarkdown, parseMarkdown } from "@/lib/posts/markdown-archive";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

const existingPost = { id: "existing", deletedAt: null, updatedAt: new Date(0), categories: [], tags: [] };

describe("posts use cases", () => {
  const { posts, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "existing", updatedAt: new Date() });
    // 覆寫匯入另讀完整資料，以保存版本並檢查發布條件
    posts.getById.mockResolvedValue({ ...existingPost, type: "ARTICLE", status: "DRAFT" });
  });

  describe("importPosts", () => {
    const importData = [
        { slug: "s1", title: "t1", excerpt: "e1", content: "c1" },
        { slug: "s2", title: "t2", excerpt: "e2", content: "c2" }
    ];

    it("新增與覆寫匯入逐篇拒絕清理後空白的文章", async () => {
      posts.getBySlug.mockResolvedValueOnce(existingPost).mockResolvedValue(null);
      const invalid = importData.map(post => ({ ...post, status: "PUBLISHED", content: "<script>文字</script>" }));
      const result = await useCases.importPosts({ posts: [...invalid, { ...importData[0], slug: "ok", status: "PUBLISHED" }], mode: "overwrite" });
      expect(result.errors).toHaveLength(2);
      expect(result).toMatchObject({ created: 1, updated: 0 });
    });

    it("封存保留案例類型，錯誤類型逐篇拒絕", async () => {
      posts.getBySlug.mockResolvedValue(null);
      const item = { ...importData[0], type: "CASE" };
      const restored = parseMarkdown(serializePostToMarkdown(item));
      const result = await useCases.importPosts({ posts: [restored, { ...item, type: "錯誤" }] });
      expect(result.errors).toHaveLength(1);
      expect(posts.create).toHaveBeenCalledWith(expect.objectContaining({ type: "CASE" }));
    });

    it("舊檔覆寫案例時不指定新類型", async () => {
      posts.getBySlug.mockResolvedValue({ ...existingPost, type: "CASE" });
      const result = await useCases.importPosts({ posts: [importData[0]], mode: "overwrite" });
      expect(result.updated).toBe(1);
      expect(posts.updateWithVersion.mock.calls[0][0].update.type).toBeUndefined();
    });

    it("creates new posts", async () => {
        posts.getBySlug.mockResolvedValue(null); // No existing
        const result = await useCases.importPosts({ posts: importData });

        expect(result.created).toBe(2);
        expect(posts.create).toHaveBeenCalledTimes(2);
    });

    it("skips existing posts by default", async () => {
        posts.getBySlug.mockResolvedValue(existingPost);
        const result = await useCases.importPosts({ posts: importData });

        expect(result.created).toBe(0);
        expect(result.skipped).toBe(2);
        expect(posts.create).not.toHaveBeenCalled();
        expect(posts.updateWithVersion).not.toHaveBeenCalled();
    });

    it("overwrites existing posts if mode=overwrite", async () => {
        posts.getBySlug.mockResolvedValue(existingPost);
        const result = await useCases.importPosts({ posts: importData, mode: "overwrite" });

        expect(result.updated).toBe(2);
        expect(posts.updateWithVersion).toHaveBeenCalledTimes(2);
    });

    it("匯入期間文章被他人更新時回報錯誤，不計入更新", async () => {
        posts.getBySlug.mockResolvedValue(existingPost);
        posts.updateWithVersion.mockResolvedValue({ ok: false, reason: "conflict" });
        const result = await useCases.importPosts({ posts: [importData[0]], mode: "overwrite" });

        expect(result.updated).toBe(0);
        expect(result.errors[0]).toContain("匯入期間被更新");
    });

    it("資料庫錯誤的原文只進日誌，不回給使用者", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        posts.getBySlug.mockResolvedValue(null);
        posts.create.mockRejectedValue(new Error("Unique constraint failed on the fields: (`slug`)"));
        const result = await useCases.importPosts({ posts: [importData[0]] });

        expect(result.errors).toEqual(["匯入 s1 失敗: 系統發生錯誤，請稍後再試"]);
        expect(JSON.stringify(log.mock.calls)).toContain("posts.import_failed");
    });

    it("handles errors gracefully", async () => {
        // Missing required field
        const invalidData = [{ slug: "s3" }];
        // @ts-ignore
        const result = await useCases.importPosts({ posts: invalidData });

        expect(result.errors.length).toBe(1);
    });

    it("rejects a non-boolean allowRawHtml with a validation error instead of coercing", async () => {
        posts.getBySlug.mockResolvedValue(null);
        const result = await useCases.importPosts({
          // @ts-expect-error - deliberately invalid non-boolean flag
          posts: [{ slug: "bad", title: "t", excerpt: "e", content: "c", allowRawHtml: "yes" }],
        });

        expect(result.errors.length).toBe(1);
        expect(result.created).toBe(0);
        expect(posts.create).not.toHaveBeenCalled();
        expect(posts.updateWithVersion).not.toHaveBeenCalled();
    });

    it("preserves raw HTML mode on import", async () => {
        posts.getBySlug.mockResolvedValue(null);
        // @ts-ignore
        await useCases.importPosts({
          posts: [
            {
              slug: "raw1",
              title: "t",
              excerpt: "e",
              content: '<div style="color:red">hi</div>',
              allowRawHtml: true,
            },
          ],
        });

        expect(posts.create).toHaveBeenCalledWith(
          expect.objectContaining({
            allowRawHtml: true,
            content: expect.stringContaining('style="color:red"'),
          })
        );
    });

    it("strict sanitize without flag", async () => {
        posts.getBySlug.mockResolvedValue(null);
        await useCases.importPosts({
          posts: [
            {
              slug: "plain1",
              title: "t",
              excerpt: "e",
              content: '<div style="color:red">hi</div>',
            },
          ],
        });

        expect(posts.create).toHaveBeenCalledWith(
          expect.objectContaining({
            allowRawHtml: false,
          })
        );
        const callArg = posts.create.mock.calls[0][0];
        expect(callArg.content).not.toContain("style=");
        expect(callArg.content).not.toContain("<div");
    });

    it("preserves showRawHtmlToc on import (create path)", async () => {
        posts.getBySlug.mockResolvedValue(null);
        // @ts-ignore - showRawHtmlToc not yet declared on ImportPost input type
        await useCases.importPosts({
          posts: [
            {
              slug: "toc-create",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
              allowRawHtml: true,
              showRawHtmlToc: true,
            },
          ],
        });

        expect(posts.create).toHaveBeenCalledWith(
          expect.objectContaining({
            allowRawHtml: true,
            showRawHtmlToc: true,
          })
        );
    });

    it("preserves showRawHtmlToc on import (overwrite path)", async () => {
        posts.getBySlug.mockResolvedValue(existingPost);
        // @ts-ignore - showRawHtmlToc not yet declared on ImportPost input type
        await useCases.importPosts({
          posts: [
            {
              slug: "toc-overwrite",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
              allowRawHtml: true,
              showRawHtmlToc: true,
            },
          ],
          mode: "overwrite",
        });

        expect(posts.updateWithVersion).toHaveBeenCalledWith(expect.objectContaining({
          id: "existing",
          update: expect.objectContaining({ allowRawHtml: true, showRawHtmlToc: true }),
        }));
    });

    it("defaults missing showRawHtmlToc to false on import (create path)", async () => {
        posts.getBySlug.mockResolvedValue(null);
        await useCases.importPosts({
          posts: [
            {
              slug: "toc-default-create",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
            },
          ],
        });

        const callArg = posts.create.mock.calls[0][0];
        expect(callArg.showRawHtmlToc).toBe(false);
    });

    it("defaults missing showRawHtmlToc to false on import (overwrite path)", async () => {
        posts.getBySlug.mockResolvedValue(existingPost);
        await useCases.importPosts({
          posts: [
            {
              slug: "toc-default-overwrite",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
            },
          ],
          mode: "overwrite",
        });

        const callArg = posts.updateWithVersion.mock.calls[0][0].update;
        expect(callArg.showRawHtmlToc).toBe(false);
    });

    it("normalizes showRawHtmlToc to false on import when allowRawHtml is false (create path)", async () => {
        posts.getBySlug.mockResolvedValue(null);
        await useCases.importPosts({
          posts: [
            {
              slug: "toc-norm-create",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
              allowRawHtml: false,
              showRawHtmlToc: true,
            },
          ],
        });

        const callArg = posts.create.mock.calls[0][0];
        expect(callArg.showRawHtmlToc).toBe(false);
    });

    it("normalizes showRawHtmlToc to false on import when allowRawHtml is false (overwrite path)", async () => {
        posts.getBySlug.mockResolvedValue(existingPost);
        await useCases.importPosts({
          posts: [
            {
              slug: "toc-norm-overwrite",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
              allowRawHtml: false,
              showRawHtmlToc: true,
            },
          ],
          mode: "overwrite",
        });

        const callArg = posts.updateWithVersion.mock.calls[0][0].update;
        expect(callArg.showRawHtmlToc).toBe(false);
    });

    it("does not truthy-coerce a non-boolean showRawHtmlToc on import", async () => {
        posts.getBySlug.mockResolvedValue(null);
        const result = await useCases.importPosts({
          posts: [
            {
              slug: "toc-nonbool",
              title: "t",
              excerpt: "e",
              content: "<p>hi</p>",
              // @ts-ignore - intentionally non-boolean to assert it is rejected, not truthy-coerced
              showRawHtmlToc: "yes",
            },
          ],
        });

        // Spec: a non-boolean raw flag SHALL produce a validation error, not be coerced then written.
        expect(result.errors.length).toBe(1);
        expect(result.created).toBe(0);
        expect(posts.create).not.toHaveBeenCalled();
    });
  });

  describe("exportPosts", () => {
    it("exports all posts when no ids provided", async () => {
      posts.listForExport.mockResolvedValue([
        { slug: "p1", title: "Post 1", content: "content1" },
        { slug: "p2", title: "Post 2", content: "content2" },
      ]);

      const result = await useCases.exportPosts({});

      expect(posts.listForExport).toHaveBeenCalledWith(expect.objectContaining({ ids: undefined }));
      expect(result).toHaveLength(2);
    });

    it("exports specific posts by ids", async () => {
      posts.listForExport.mockResolvedValue([
        { slug: "p1", title: "Post 1", content: "content1" },
      ]);

      const result = await useCases.exportPosts({ ids: ["id1"] });

      expect(posts.listForExport).toHaveBeenCalledWith(expect.objectContaining({ ids: ["id1"] }));
      expect(result).toHaveLength(1);
    });
  });
});
