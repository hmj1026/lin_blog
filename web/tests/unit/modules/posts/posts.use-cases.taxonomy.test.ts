import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

describe("posts use cases", () => {
  const { categories, tags, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("category CRUD", () => {
    it("createCategory calls repo with parsed data", async () => {
      categories.create.mockResolvedValue({ id: "c1" });
      await useCases.createCategory({ name: "Test Category", slug: "test-category" });
      expect(categories.create).toHaveBeenCalledWith(expect.objectContaining({
        name: "Test Category",
        slug: "test-category",
      }));
    });

    it("updateCategory calls repo with parsed data", async () => {
      categories.update.mockResolvedValue({ id: "c1" });
      await useCases.updateCategory("c1", { name: "Updated", slug: "updated-name" });
      expect(categories.update).toHaveBeenCalledWith("c1", expect.objectContaining({
        name: "Updated",
        slug: "updated-name",
      }), { actorId: null });
    });

    it("removeCategory calls softDelete", async () => {
      categories.countPostsByCategory.mockResolvedValue(3);
      categories.softDelete.mockResolvedValue({ id: "c1" });
      const result = await useCases.removeCategory("c1");
      expect(categories.softDelete).toHaveBeenCalledWith("c1");
      expect(result).toEqual({ id: "c1", affectedPosts: 3 });
    });

    it("getCategoryDeletionImpact reports affected posts before deletion", async () => {
      categories.countPostsByCategory.mockResolvedValue(3);

      await expect(useCases.getCategoryDeletionImpact("c1")).resolves.toEqual({ affectedPosts: 3 });
    });

    it("restoreCategory delegates to the repository", async () => {
      categories.restore.mockResolvedValue({ id: "c1" });

      await expect(useCases.restoreCategory("c1")).resolves.toEqual({ id: "c1" });
      expect(categories.restore).toHaveBeenCalledWith("c1");
    });
  });

  describe("tag CRUD", () => {
    it("createTag calls repo with parsed data", async () => {
      tags.create.mockResolvedValue({ id: "t1" });
      await useCases.createTag({ name: "Test Tag", slug: "test-tag" });
      expect(tags.create).toHaveBeenCalledWith(expect.objectContaining({
        name: "Test Tag",
        slug: "test-tag",
      }));
    });

    it("updateTag calls repo with parsed data", async () => {
      tags.update.mockResolvedValue({ id: "t1" });
      await useCases.updateTag("t1", { name: "Updated", slug: "updated-name" });
      expect(tags.update).toHaveBeenCalledWith("t1", expect.objectContaining({
        name: "Updated",
        slug: "updated-name",
      }), { actorId: null });
    });

    it("removeTag calls softDelete", async () => {
      tags.softDelete.mockResolvedValue(undefined);
      await useCases.removeTag("t1");
      expect(tags.softDelete).toHaveBeenCalledWith("t1");
    });
  });
});
