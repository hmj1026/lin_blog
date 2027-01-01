import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";
import { ApiException } from "@/lib/errors";

describe("categories use cases", () => {
  const { categories, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("category operations", () => {
    it("listActiveCategories() filters by showInNav", async () => {
      categories.listActive.mockResolvedValue([
        { id: "c1", slug: "strategy", name: "策略" },
      ]);
      const result = await useCases.listActiveCategories({ showInNav: true });
      expect(categories.listActive).toHaveBeenCalledWith({ showInNav: true });
      expect(result).toHaveLength(1);
    });

    it("mergeCategory() rejects merging a category into itself with a 4xx ApiException, not a plain Error", async () => {
      const error = await useCases.mergeCategory("c1", "c1").catch((e) => e);
      expect(error).toBeInstanceOf(ApiException);
      expect(error).toHaveProperty("message", expect.stringContaining("不能合併到自身"));
      expect(categories.merge).not.toHaveBeenCalled();
    });

    it("mergeCategory() moves relations through the repository", async () => {
      categories.merge.mockResolvedValue({ id: "c1", movedPosts: 3 });
      await expect(useCases.mergeCategory("c1", "c2")).resolves.toEqual({ id: "c1", movedPosts: 3 });
      expect(categories.merge).toHaveBeenCalledWith("c1", "c2", null);
    });
  });
});

describe("tags use cases", () => {
  const { tags, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("tag operations", () => {
    it("restoreTag() restores a soft-deleted tag", async () => {
      tags.restore.mockResolvedValue({ id: "t1" });
      await useCases.restoreTag("t1");
      expect(tags.restore).toHaveBeenCalledWith("t1");
    });

    it("mergeTag() rejects self merge and otherwise delegates atomically", async () => {
      const error = await useCases.mergeTag("t1", "t1").catch((e) => e);
      expect(error).toBeInstanceOf(ApiException);
      expect(error).toHaveProperty("message", expect.stringContaining("不能合併到自身"));
      expect(tags.merge).not.toHaveBeenCalled();
      tags.merge.mockResolvedValue({ id: "t1", movedPosts: 2 });
      await expect(useCases.mergeTag("t1", "t2")).resolves.toEqual({ id: "t1", movedPosts: 2 });
      expect(tags.merge).toHaveBeenCalledWith("t1", "t2", null);
    });
  });
});
