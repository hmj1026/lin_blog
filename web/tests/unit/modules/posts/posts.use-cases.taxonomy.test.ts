import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPostsFixture } from "./posts.use-cases.fixtures";

describe("posts use cases", () => {
  const { categories, tags, useCases } = createPostsFixture();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("category CRUD", () => {
    it("createCategory calls repo with parsed data", async () => {
      categories.create.mockResolvedValue({ status: "saved", record: { id: "c1" } });
      await useCases.createCategory({ name: "Test Category", slug: "test-category" });
      expect(categories.create).toHaveBeenCalledWith(expect.objectContaining({
        name: "Test Category",
        slug: "test-category",
      }));
    });

    it("updateCategory calls repo with parsed data", async () => {
      categories.update.mockResolvedValue({ status: "saved", record: { id: "c1" } });
      await useCases.updateCategory("c1", { name: "Updated", slug: "updated-name", showInNav: false, navOrder: 10 });
      expect(categories.update).toHaveBeenCalledWith("c1", expect.objectContaining({
        showInNav: false,
        navOrder: 10,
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
      tags.create.mockResolvedValue({ status: "saved", record: { id: "t1" } });
      await useCases.createTag({ name: "Test Tag", slug: "test-tag" });
      expect(tags.create).toHaveBeenCalledWith(expect.objectContaining({
        name: "Test Tag",
        slug: "test-tag",
      }));
    });

    it("updateTag calls repo with parsed data", async () => {
      tags.update.mockResolvedValue({ status: "saved", record: { id: "t1" } });
      await useCases.updateTag("t1", { name: "Updated", slug: "updated-name" });
      expect(tags.update).toHaveBeenCalledWith("t1", expect.objectContaining({
        name: "Updated",
        slug: "updated-name",
      }), { actorId: null });
    });

    it("removeTag calls softDelete", async () => {
      tags.softDelete.mockResolvedValue({ id: "t1" });
      await useCases.removeTag("t1");
      expect(tags.softDelete).toHaveBeenCalledWith("t1");
    });
  });
});

describe.each([
  ["分類", "categories", "createCategory", "updateCategory", "removeCategory", "restoreCategory"],
  ["標籤", "tags", "createTag", "updateTag", "removeTag", "restoreTag"],
] as const)("%s 寫入結果", (label, key, create, update, remove, restore) => {
  const input = { name: "名稱", slug: "used" };
  const revision = { actorId: "u1", kind: "RESTORE" } as const;

  it.each([undefined, "舊項目"])("新增與還原變更遇到代稱衝突，垃圾桶占用者為 %s", async (deletedOccupantName) => {
    const fixture = createPostsFixture();
    const repo = fixture[key];
    const duplicate = { status: "duplicate", deletedOccupantName };
    repo.create.mockResolvedValue(duplicate);
    repo.update.mockResolvedValue(duplicate);
    const message = deletedOccupantName
      ? `代稱已被使用：垃圾桶中的${label}「舊項目」占用此代稱，請到垃圾桶復原並改掉它的代稱，或改用其他代稱`
      : "代稱已被使用";

    await expect(fixture.useCases[create](input)).rejects.toMatchObject({ status: 409, message });
    await expect(fixture.useCases[update]("1", input, revision)).rejects.toMatchObject({ status: 409, message });
    expect(repo.update).toHaveBeenCalledWith("1", input, revision);
    expect(repo.listAll).not.toHaveBeenCalled();
  });

  it("更新、刪除或還原不存在的項目回報 404", async () => {
    const fixture = createPostsFixture();
    const repo = fixture[key];
    repo.update.mockResolvedValue({ status: "missing" });
    repo.softDelete.mockResolvedValue(null);
    repo.restore.mockResolvedValue(null);
    const error = { status: 404, message: `${label}不存在` };

    await expect(fixture.useCases[update]("1", input)).rejects.toMatchObject(error);
    await expect(fixture.useCases[remove]("1")).rejects.toMatchObject(error);
    await expect(fixture.useCases[restore]("1")).rejects.toMatchObject(error);
  });
});
