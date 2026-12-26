import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  category: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  tag: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));

// 變更紀錄由整合測試驗證；這裡只看被包住的寫入
vi.mock("@/modules/revisions/record", async (original) => ({
  ...(await original<typeof import("@/modules/revisions/record")>()),
  withRevision: (_tx: unknown, _target: unknown, _read: unknown, write: () => unknown) => write(),
  lockRevisions: vi.fn(),
  recordMerge: vi.fn(),
}));

import { categoryRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/category.repository.prisma";
import { tagRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/tag.repository.prisma";
import { ApiException } from "@/lib/errors";

/** 舊代稱紀錄由整合測試驗證。 */
const slugHistory = () => ({ findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() });

describe("taxonomy repositories", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps active post relation counts into the category admin DTO", async () => {
    prismaMock.category.findMany.mockResolvedValue([{ id: "c1", name: "分類", slug: "cat", description: null, showInNav: false, navOrder: 0, deletedAt: null, createdAt: new Date(), updatedAt: new Date(), _count: { posts: 4 } }]);
    await expect(categoryRepositoryPrisma.listAll()).resolves.toEqual([
      expect.objectContaining({ id: "c1", postCount: 4 }),
    ]);
  });

  it("maps active post relation counts into the tag admin DTO", async () => {
    prismaMock.tag.findMany.mockResolvedValue([{ id: "t1", name: "標籤", slug: "tag", deletedAt: null, createdAt: new Date(), updatedAt: new Date(), _count: { posts: 2 } }]);
    await expect(tagRepositoryPrisma.listAll()).resolves.toEqual([
      expect.objectContaining({ id: "t1", postCount: 2 }),
    ]);
  });

  it("moves category relations in one batched connect/disconnect and soft-deletes the source", async () => {
    const tx = {
      category: {
        findUnique: vi.fn()
          .mockResolvedValueOnce({ deletedAt: null, posts: [{ id: "p1", deletedAt: null, categories: [] }, { id: "p2", deletedAt: null, categories: [] }] })
          .mockResolvedValueOnce({ deletedAt: null }),
        update: vi.fn().mockResolvedValue({ id: "c1" }),
      },
      post: { update: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      slugHistory: slugHistory(),
      $queryRaw: vi.fn(),
    };
    prismaMock.$transaction.mockImplementation((callback) => callback(tx));

    await expect(categoryRepositoryPrisma.merge("c1", "c2", null)).resolves.toEqual({ id: "c1", movedPosts: 2 });
    // 不再逐篇更新文章（避免 N+1），改由目標分類批次 connect、來源分類批次 disconnect + 軟刪除。
    expect(tx.post.update).not.toHaveBeenCalled();
    expect(tx.category.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "c2" },
      data: { posts: { connect: [{ id: "p1" }, { id: "p2" }] } },
    }));
    expect(tx.category.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "c1" },
      data: expect.objectContaining({ showInNav: false, deletedAt: expect.any(Date), posts: { disconnect: [{ id: "p1" }, { id: "p2" }] } }),
    }));
  });

  it("movedPosts 排除垃圾桶文章與已連結目標的重複關聯", async () => {
    const tx = {
      category: {
        findUnique: vi.fn()
          .mockResolvedValueOnce({ deletedAt: null, posts: [
            { id: "p1", deletedAt: null, categories: [] },              // 有效新增
            { id: "p2", deletedAt: new Date(), categories: [] },        // 垃圾桶 → 不計
            { id: "p3", deletedAt: null, categories: [{ id: "c2" }] },  // 已連結目標 → 不計
          ] })
          .mockResolvedValueOnce({ deletedAt: null }),
        update: vi.fn().mockResolvedValue({ id: "c1" }),
      },
      post: { update: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      slugHistory: slugHistory(),
      $queryRaw: vi.fn(),
    };
    prismaMock.$transaction.mockImplementation((callback) => callback(tx));

    // 三篇來源文章但只有 1 篇為有效新增關聯，movedPosts 應為 1（而非總數 3）。
    await expect(categoryRepositoryPrisma.merge("c1", "c2", null)).resolves.toEqual({ id: "c1", movedPosts: 1 });
  });

  it("does not mutate when the tag merge target is deleted", async () => {
    const tx = {
      tag: {
        findUnique: vi.fn()
          .mockResolvedValueOnce({ deletedAt: null, posts: [{ id: "p1" }] })
          .mockResolvedValueOnce({ deletedAt: new Date() }),
        update: vi.fn(),
      },
      post: { update: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      $queryRaw: vi.fn(),
    };
    prismaMock.$transaction.mockImplementation((callback) => callback(tx));

    const error = await tagRepositoryPrisma.merge("t1", "t2", null).catch((e) => e);
    expect(error).toBeInstanceOf(ApiException);
    expect(error).toHaveProperty("message", "目標標籤不存在或已刪除");
    expect(tx.post.update).not.toHaveBeenCalled();
    expect(tx.tag.update).not.toHaveBeenCalled();
  });
});

describe.each([
  ["category", categoryRepositoryPrisma],
  ["tag", tagRepositoryPrisma],
] as const)("%s 寫入結果", (kind, repo) => {
  const input = { name: "項目", slug: "used" };
  const record = { ...input, id: "1", deletedAt: null };
  const revision = { actorId: "u1" };
  const model = { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() };
  const client = prismaMock[kind];
  const failure = (code: string) => new Prisma.PrismaClientKnownRequestError("資料庫錯誤", { code, clientVersion: "test" });

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation((work) => work({ [kind]: model, slugHistory: slugHistory() }));
    model.findUnique.mockResolvedValue(record);
  });

  it("新增與更新成功時回傳原紀錄，不查詢占用者", async () => {
    model.create.mockResolvedValue(record);
    model.update.mockResolvedValue(record);
    await expect(repo.create(input)).resolves.toEqual({ status: "saved", record });
    await expect(repo.update("1", input, revision)).resolves.toEqual({ status: "saved", record });
    expect(client.findUnique).not.toHaveBeenCalled();
  });

  it.each([null, new Date()])("代稱衝突時只提供已刪除占用者的名稱，刪除時間為 %s", async (deletedAt) => {
    model.create.mockRejectedValue(failure("P2002"));
    model.update.mockRejectedValue(failure("P2002"));
    client.findUnique.mockResolvedValue({ name: "占用者", deletedAt });
    const expected = deletedAt ? { status: "duplicate", deletedOccupantName: "占用者" } : { status: "duplicate" };

    await expect(repo.create(input)).resolves.toStrictEqual(expected);
    await expect(repo.update("1", input, revision)).resolves.toStrictEqual(expected);
    expect(client.findUnique).toHaveBeenCalledWith({ where: { slug: "used" }, select: { name: true, deletedAt: true } });
    expect(client.findMany).not.toHaveBeenCalled();
  });

  it("更新前已找不到項目時不執行寫入", async () => {
    model.findUnique.mockResolvedValue(null);
    await expect(repo.update("1", input, revision)).resolves.toEqual({ status: "missing" });
    expect(model.update).not.toHaveBeenCalled();
  });

  it("已刪除項目保留原有的錯誤提示，且不改寫代稱", async () => {
    model.findUnique.mockResolvedValue({ ...record, deletedAt: new Date() });
    const label = kind === "category" ? "分類" : "標籤";
    await expect(repo.update("1", input, revision)).rejects.toMatchObject({ status: 404, message: `${label}不存在或已刪除` });
    expect(model.update).not.toHaveBeenCalled();
  });

  it("寫入時才找不到項目也會轉換結果", async () => {
    model.update.mockRejectedValue(failure("P2025"));
    client.update.mockRejectedValue(failure("P2025"));
    await expect(repo.update("1", input, revision)).resolves.toEqual({ status: "missing" });
    await expect(repo.softDelete("1")).resolves.toBeNull();
    await expect(repo.restore("1")).resolves.toBeNull();
  });

  it("其他資料庫錯誤原樣拋出", async () => {
    const error = failure("P2034");
    model.create.mockRejectedValue(error);
    client.update.mockRejectedValue(error);
    await expect(repo.create(input)).rejects.toBe(error);
    await expect(repo.softDelete("1")).rejects.toBe(error);
    expect(client.findUnique).not.toHaveBeenCalled();
  });
});
