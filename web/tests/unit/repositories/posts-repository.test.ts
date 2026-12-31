import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

// Mock Prisma
vi.mock("@/lib/db", () => {
  const prisma: any = {
    post: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
      updateManyAndReturn: vi.fn(),
    },
    postVersion: {
      create: vi.fn(),
    },
    slugHistory: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
    $queryRaw: vi.fn(),
    upload: {
      findMany: vi.fn(async () => []),
    },
    category: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    tag: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    // 以 mocked prisma 自身作為 transaction client（tx），讓 updateWithVersion 內的
    // tx.post / tx.postVersion 呼叫落在同一組 mock 上，方便斷言。
    $transaction: vi.fn(async (cb: (tx: any) => Promise<unknown>) => cb(prisma)),
    $executeRaw: vi.fn(),
  };
  return { prisma };
});

// Import after mock
import { postRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/post.repository.prisma";
import { categoryRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/category.repository.prisma";
import { tagRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/tag.repository.prisma";

describe("postRepositoryPrisma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.post.findMany).mockReset();
    vi.mocked(prisma.slugHistory.findMany).mockReset();
  });

  it("查詢相同字首的所有文章含垃圾桶與文章舊代稱", async () => {
    vi.mocked(prisma.post.findMany).mockResolvedValueOnce([{ slug: "文" }] as never);
    vi.mocked(prisma.slugHistory.findMany).mockResolvedValueOnce([{ slug: "文-2" }] as never);
    expect(await postRepositoryPrisma.listUsedSlugs("文")).toEqual(["文", "文-2"]);
    const slug = { startsWith: "文" };
    expect(prisma.post.findMany).toHaveBeenCalledWith({ where: { slug }, select: { slug: true } });
    expect(prisma.slugHistory.findMany).toHaveBeenCalledWith({ where: { resourceType: "POST", slug }, select: { slug: true } });
  });

  describe("listPublished", () => {
    it("calls prisma with correct filters", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listPublished({});
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: "PUBLISHED",
            deletedAt: null,
          }),
        })
      );
    });

    it("selects showRawHtmlToc in the post list item projection", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listPublished({});
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            showRawHtmlToc: true,
          }),
        })
      );
    });

    it("filters by categorySlug when provided", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listPublished({ categorySlug: "strategy" });
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            categories: expect.objectContaining({
              some: { slug: "strategy" },
            }),
          }),
        })
      );
    });

    it("filters by featured when provided", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listPublished({ featured: true });
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            featured: true,
          }),
        })
      );
    });

    it("bounds take to 100 when no take is provided", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listPublished({});
      const call = (prisma.post.findMany as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
      expect(call.take).toBeLessThanOrEqual(100);
    });

    it("clamps take to 100 even when caller requests a larger value", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listPublished({ take: 100000 });
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 100 })
      );
    });
  });

  describe("listPublishedPaginated", () => {
    it("公開列表的頁碼超過總頁數時改讀最後一頁，不誤報找不到文章", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: "p-1", type: "ARTICLE", status: "PUBLISHED" }]);
      (prisma.post.count as ReturnType<typeof vi.fn>).mockResolvedValue(21);

      const result = await postRepositoryPrisma.listPublishedPaginated({ page: 99, pageSize: 20 });

      expect(result.data).toHaveLength(1);
      expect(result.pagination).toEqual({ page: 2, pageSize: 20, total: 21, totalPages: 2 });
    });
  });

  describe("getBySlug", () => {
    it("returns post when found", async () => {
      const mockPost = {
        id: "p1",
        slug: "test-post",
        title: "Test",
        type: "ARTICLE",
        status: "PUBLISHED",
        categories: [],
        tags: [],
        author: null,
      };
      (prisma.post.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(mockPost);
      const result = await postRepositoryPrisma.getBySlug("test-post");
      expect(result?.slug).toBe("test-post");
    });

    it("returns null when not found", async () => {
      (prisma.post.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      const result = await postRepositoryPrisma.getBySlug("non-existent");
      expect(result).toBeNull();
    });
  });

  describe("softDelete", () => {
    it("sets deletedAt timestamp", async () => {
      (prisma.post.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
      await postRepositoryPrisma.softDelete("p1");
      expect(prisma.post.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "p1" },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });
  });

  describe("batchAction", () => {
    it("publishes multiple posts", async () => {
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ type: "ARTICLE", title: "t", slug: "demo", excerpt: "摘要", content: "內文", metrics: [] });
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 3 });
      await postRepositoryPrisma.batchAction({
        action: "publish",
        postIds: ["p1", "p2", "p3"],
      });
      expect(prisma.post.updateMany).toHaveBeenCalledTimes(3);
      expect(prisma.post.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: "p1", deletedAt: null, status: "DRAFT" },
        data: { status: "PUBLISHED", publishBlockedReason: null },
      });
    });

    it("批次發布逐篇拒絕待補的文章，排程保留更新時間與原因", async () => {
      const post = { id: "p1", slug: "demo", title: "文章", type: "ARTICLE", excerpt: "【待補】", content: "內文", updatedAt: new Date() };
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(post);
      const result = await postRepositoryPrisma.batchAction({ action: "publish", postIds: ["p1"] });
      expect(result.results).toMatchObject([{ error: "blocked", reason: expect.stringContaining("摘要") }]);
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValueOnce([post]);
      await postRepositoryPrisma.publishDueScheduled(new Date());
      expect(prisma.post.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: { updatedAt: post.updatedAt, publishBlockedReason: expect.stringContaining("摘要") },
      }));
    });

    it("批次與定時發布都拒絕清理後空白的舊草稿", async () => {
      const post = { id: "p1", slug: "demo", title: "文章", type: "ARTICLE", excerpt: "摘要", allowRawHtml: true, content: "<iframe>文字</iframe>", updatedAt: new Date() };
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(post);
      const result = await postRepositoryPrisma.batchAction({ action: "publish", postIds: ["p1"] });
      expect(result.results).toMatchObject([{ error: "blocked", reason: expect.stringContaining("內容") }]);
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValueOnce([post]);
      await postRepositoryPrisma.publishDueScheduled(new Date());
      expect(prisma.post.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: { updatedAt: post.updatedAt, publishBlockedReason: expect.stringContaining("內容") },
      }));
    });

    it("批次發布只更新檢查過的那一版", async () => {
      const updatedAt = new Date("2026-01-01T00:00:00Z");
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ type: "ARTICLE", title: "t", slug: "demo", excerpt: "摘要", content: "內文", metrics: [], updatedAt });
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 });

      const result = await postRepositoryPrisma.batchAction({ action: "publish", postIds: ["p1"] });

      expect(prisma.post.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: "p1", deletedAt: null, status: "DRAFT", updatedAt },
      }));
      expect(result.results).toEqual([{ id: "p1", ok: false, error: "not-applicable" }]);
    });

    it("deletes multiple posts (soft delete)", async () => {
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 2 });
      await postRepositoryPrisma.batchAction({
        action: "delete",
        postIds: ["p1", "p2"],
      });
      expect(prisma.post.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        })
      );
    });

    it("returns per-post success and failure details", async () => {
      (prisma.post.updateMany as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      const result = await postRepositoryPrisma.batchAction({ action: "draft", postIds: ["p1", "missing"] });
      expect(result).toEqual({
        count: 1,
        results: [
          { id: "p1", ok: true },
          { id: "missing", ok: false, error: "not-applicable" },
        ],
      });
    });

    it("單筆寫入失敗不影響其他文章，並記錄失敗的文章與動作", async () => {
      (prisma.post.updateMany as ReturnType<typeof vi.fn>)
        .mockRejectedValueOnce(new Error("db unavailable"))
        .mockResolvedValueOnce({ count: 1 });

      const result = await postRepositoryPrisma.batchAction({ action: "delete", postIds: ["p1", "p2"] });

      expect(result.results).toEqual([{ id: "p1", ok: false, error: "failed" }, { id: "p2", ok: true }]);
      expect(logger.error).toHaveBeenCalledWith("posts.batch_action_failed", {
        postId: "p1",
        action: "delete",
        message: "db unavailable",
      });
    });
  });

  describe("create", () => {
    it("creates post with relations", async () => {
      // 寫入前先查分類與標籤是否已合併
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ id: "c1", name: "分類", deletedAt: null }] as never);
      vi.mocked(prisma.tag.findMany).mockResolvedValueOnce([{ id: "t1", name: "標籤", deletedAt: null }] as never);
      (prisma.post.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      await postRepositoryPrisma.create({
        slug: "s",
        title: "t",
        status: "DRAFT",
        content: "c",
        excerpt: "e",
        categoryIds: ["c1"],
        tagIds: ["t1"],
        allowRawHtml: true,
        showRawHtmlToc: true,
      });
      expect(prisma.post.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            slug: "s",
            categories: { connect: [{ id: "c1" }] },
            tags: { connect: [{ id: "t1" }] },
            allowRawHtml: true,
            showRawHtmlToc: true,
          }),
        })
      );
    });

    it("creates post with showRawHtmlToc defaulting to false when omitted", async () => {
      (prisma.post.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      await postRepositoryPrisma.create({
        slug: "s2",
        title: "t2",
        status: "DRAFT",
        content: "c",
        excerpt: "e",
        categoryIds: [],
        tagIds: [],
      });
      expect(prisma.post.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            showRawHtmlToc: false,
          }),
        })
      );
    });

    it("拒絕建立引用已軟刪除媒體的文章（取鎖後重驗）", async () => {
      (prisma.upload.findMany as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ id: "u1" }]);
      await expect(
        postRepositoryPrisma.create({
          slug: "s", title: "t", status: "DRAFT", excerpt: "e",
          content: '<img src="/api/files/u1">',
        })
      ).rejects.toThrow(/媒體已被刪除/);
      expect(prisma.upload.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: ["u1"] }, deletedAt: { not: null } } })
      );
      expect(prisma.post.create).not.toHaveBeenCalled();
    });

    it("於交易內先取得媒體引用共享 advisory lock 再建立文章", async () => {
      // 與媒體刪除的排他鎖互斥：避免刪除方確認無引用後、提交前，新文章寫入該媒體引用。
      (prisma.post.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      await postRepositoryPrisma.create({ slug: "s", title: "t", status: "DRAFT", content: "c", excerpt: "e" });

      const raw = prisma.$executeRaw as ReturnType<typeof vi.fn>;
      const sql = raw.mock.calls.map((call) => (call[0] as readonly string[]).join("?")).join("\n");
      expect(sql).toContain("pg_advisory_xact_lock_shared(");
      expect(raw.mock.invocationCallOrder[0]).toBeLessThan(
        (prisma.post.create as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0],
      );
    });
  });

  describe("代稱重複", () => {
    const content = { slug: "used", title: "t", status: "DRAFT" as const, content: "c", excerpt: "e" };
    const writes = [
      ["新增", () => postRepositoryPrisma.create(content)],
      ["更新", () => postRepositoryPrisma.updateWithVersion({ id: "p1", expectedUpdatedAt: new Date(), version: content, update: content })],
    ] as const;
    const duplicate = new Prisma.PrismaClientKnownRequestError("資料庫原文", { code: "P2002", clientVersion: "test" });

    it.each(writes)("%s時指出占用代稱的文章", async (_label, write) => {
      vi.mocked(prisma.$transaction).mockRejectedValueOnce(duplicate);
      vi.mocked(prisma.post.findUnique).mockResolvedValueOnce({ id: "p2", title: "舊文章", deletedAt: null } as never);
      await expect(write()).rejects.toMatchObject({ status: 409, message: "代稱已被使用：文章「舊文章」占用此代稱，請改用其他代稱" });
    });

    it.each(writes)("%s時說明占用者在垃圾桶", async (_label, write) => {
      vi.mocked(prisma.$transaction).mockRejectedValueOnce(duplicate);
      vi.mocked(prisma.post.findUnique).mockResolvedValueOnce({ id: "p2", title: "舊文章", deletedAt: new Date() } as never);
      await expect(write()).rejects.toMatchObject({
        status: 409, message: "代稱已被使用：垃圾桶中的文章「舊文章」占用此代稱，請到垃圾桶復原並改掉它的代稱，或改用其他代稱",
      });
    });

    it.each(writes)("%s時的其他唯一鍵衝突照原樣拋出", async (_label, write) => {
      vi.mocked(prisma.$transaction).mockRejectedValueOnce(duplicate);
      vi.mocked(prisma.post.findUnique).mockResolvedValueOnce(null);
      await expect(write()).rejects.toBe(duplicate);
    });

    it("更新時占用者是文章本身，代表衝突不在代稱", async () => {
      vi.mocked(prisma.$transaction).mockRejectedValueOnce(duplicate);
      vi.mocked(prisma.post.findUnique).mockResolvedValueOnce({ id: "p1", title: "自己", deletedAt: null } as never);
      await expect(writes[1][1]()).rejects.toBe(duplicate);
    });
  });

  describe("setFeatured", () => {
    it("只更新未刪除文章的精選欄位，並取得當下發布狀態", async () => {
      (prisma.post.updateManyAndReturn as ReturnType<typeof vi.fn>).mockResolvedValue([{ status: "PUBLISHED" }]);
      await expect(postRepositoryPrisma.setFeatured("p1", false)).resolves.toBe("PUBLISHED");
      expect(prisma.post.updateManyAndReturn).toHaveBeenCalledWith({
        where: { id: "p1", deletedAt: null },
        data: { featured: false },
        select: { status: true },
      });
      expect(prisma.postVersion.create).not.toHaveBeenCalled();
      expect(prisma.post.update).not.toHaveBeenCalled();
    });

    it("文章不存在或已刪除時回傳 null", async () => {
      vi.mocked(prisma.post.updateManyAndReturn).mockResolvedValue([]);
      await expect(postRepositoryPrisma.setFeatured("p1", true)).resolves.toBeNull();
    });
  });

  describe("updateWithVersion", () => {
    const version = { title: "old", excerpt: "e", content: "old content", allowRawHtml: false, showRawHtmlToc: false, editorId: "u1" };
    const update = { slug: "s", title: "new", excerpt: "e2", content: "new content", status: "DRAFT" as const, allowRawHtml: false, showRawHtmlToc: false, categoryIds: null, tagIds: null };
    const expectedUpdatedAt = new Date("2026-01-01T00:00:00.000Z");

    it("snapshots the version and updates the post atomically when the optimistic lock matches", async () => {
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      (prisma.postVersion.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "v1" });
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });
      (prisma.post.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ updatedAt: new Date("2026-02-02T00:00:00.000Z") });

      const result = await postRepositoryPrisma.updateWithVersion({ id: "p1", expectedUpdatedAt, version, update });

      expect(result).toEqual({ ok: true, id: "p1", updatedAt: new Date("2026-02-02T00:00:00.000Z") });
      // 版本快照與更新都發生在同一 $transaction 內。
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.postVersion.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ postId: "p1", content: "old content", editorId: "u1" }) })
      );
      // 樂觀鎖：updateMany 以 updatedAt === expectedUpdatedAt 為條件。
      expect(prisma.post.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "p1", updatedAt: expectedUpdatedAt, deletedAt: null },
          data: expect.objectContaining({ title: "new", allowRawHtml: false, showRawHtmlToc: false }),
        })
      );
    });

    it("於交易內先取得媒體引用共享 advisory lock 再寫入版本與更新", async () => {
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      (prisma.postVersion.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "v1" });
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });
      (prisma.post.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ updatedAt: new Date() });

      await postRepositoryPrisma.updateWithVersion({ id: "p1", expectedUpdatedAt, version, update });

      const raw = prisma.$executeRaw as ReturnType<typeof vi.fn>;
      const sql = raw.mock.calls.map((call) => (call[0] as readonly string[]).join("?")).join("\n");
      expect(sql).toContain("pg_advisory_xact_lock_shared(");
      expect(raw.mock.invocationCallOrder[0]).toBeLessThan(
        (prisma.post.updateMany as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0],
      );
    });

    it("returns conflict (and does not commit the version) when the optimistic lock does not match", async () => {
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      (prisma.postVersion.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "v1" });
      // count === 0 表示他人已更新（updatedAt 已變）。
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 });

      const result = await postRepositoryPrisma.updateWithVersion({ id: "p1", expectedUpdatedAt, version, update });

      expect(result).toEqual({ ok: false, reason: "conflict" });
    });

    it("returns not-found when the post does not exist", async () => {
      (prisma.post.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      const result = await postRepositoryPrisma.updateWithVersion({ id: "missing", expectedUpdatedAt, version, update });

      expect(result).toEqual({ ok: false, reason: "not-found" });
      expect(prisma.postVersion.create).not.toHaveBeenCalled();
    });
  });

  describe("listForAdmin", () => {
    it("applies bounded URL filters, sorting and pagination", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      (prisma.post.count as ReturnType<typeof vi.fn>).mockResolvedValue(55);
      const result = await postRepositoryPrisma.listForAdmin({
        query: "launch",
        status: "DRAFT",
        categoryId: "cat-1",
        tagId: "tag-1",
        featured: true,
        deleted: false,
        sort: "title-asc",
        page: 2,
        pageSize: 25,
      });
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deletedAt: null,
            AND: [{ status: "DRAFT" }],
            featured: true,
            categories: { some: { id: "cat-1" } },
            tags: { some: { id: "tag-1" } },
            OR: expect.arrayContaining([
              { title: { contains: "launch", mode: "insensitive" } },
              { slug: { contains: "launch", mode: "insensitive" } },
            ]),
          }),
          orderBy: [{ title: "asc" }, { id: "desc" }],
          skip: 25,
          take: 25,
        })
      );
      expect(result.pagination).toEqual({ page: 2, pageSize: 25, total: 55, totalPages: 3 });
    });

    it("clamps the page to the actual last page when the requested page is now empty", async () => {
      // 刪文後總頁數縮減時，仍以原頁碼查詢會回傳空列表且分頁元件無法導回，需以最後一頁重查。
      (prisma.post.findMany as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: "p-1", type: "ARTICLE", status: "DRAFT" }]);
      (prisma.post.count as ReturnType<typeof vi.fn>).mockResolvedValue(21);

      const result = await postRepositoryPrisma.listForAdmin({ deleted: false, sort: "updated-desc", page: 5, pageSize: 20 });

      expect(prisma.post.findMany).toHaveBeenCalledTimes(2);
      expect((prisma.post.findMany as ReturnType<typeof vi.fn>).mock.calls[1][0]).toEqual(
        expect.objectContaining({ skip: 20, take: 20 })
      );
      expect(result.pagination).toEqual({ page: 2, pageSize: 20, total: 21, totalPages: 2 });
      expect(result.data).toHaveLength(1);
    });

    it("queries the trash explicitly instead of mixing deleted posts", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      (prisma.post.count as ReturnType<typeof vi.fn>).mockResolvedValue(0);
      await postRepositoryPrisma.listForAdmin({ deleted: true, sort: "updated-desc", page: 1, pageSize: 20 });
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ deletedAt: { not: null } }), take: 20 })
      );
    });
  });

  describe("restore", () => {
    it("clears the deletion timestamp", async () => {
      (prisma.post.update as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
      await postRepositoryPrisma.restore("p1");
      expect(prisma.post.update).toHaveBeenCalledWith({
        where: { id: "p1" },
        data: { deletedAt: null },
        select: { id: true },
      });
    });
  });

  describe("publishDueScheduled", () => {
    const ready = { type: "ARTICLE", title: "文章", excerpt: "摘要", content: "內文" };
    it("publishes posts due for schedule with atomic eligibility re-check", async () => {
      const publishedAt = new Date();
      (prisma.post.findMany as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce([{ ...ready, id: "p1", slug: "s1", publishedAt }])
        .mockResolvedValueOnce([{ id: "p1" }]);
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });

      const now = new Date();
      const result = await postRepositoryPrisma.publishDueScheduled(now);

      expect(prisma.post.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: {
            status: "SCHEDULED",
            publishedAt: { lte: now },
            deletedAt: null,
          },
        })
      );

      // updateMany 須以完整資格條件單次批次原子重驗，而非只依先前取得的 ID 更新。
      expect(prisma.post.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: ["p1"] }, status: "SCHEDULED", publishedAt: { lte: now }, deletedAt: null },
          data: { status: "PUBLISHED", publishBlockedReason: null },
        })
      );
      expect(result).toEqual({ count: 1, published: [{ id: "p1", slug: "s1", publishedAt, type: "ARTICLE" }] });
    });

    it("排程發布只更新檢查過的版本", async () => {
      const updatedAt = new Date("2026-01-01T00:00:00Z");
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ ...ready, id: "p1", slug: "s1", publishedAt: new Date(), updatedAt }]);
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 });

      await postRepositoryPrisma.publishDueScheduled(new Date());

      expect(prisma.post.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ updatedAt: { in: [updatedAt] } }),
      }));
    });

    it("excludes posts that lost eligibility between findMany and updateMany", async () => {
      // 競態情境：p2 在 findMany 後被取消排程／延後，批次 updateMany 資格重驗未命中 p2。
      (prisma.post.findMany as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce([
          { ...ready, id: "p1", slug: "s1", publishedAt: new Date() },
          { ...ready, id: "p2", slug: "s2", publishedAt: new Date() },
        ])
        .mockResolvedValueOnce([{ id: "p1" }]);
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });

      const result = await postRepositoryPrisma.publishDueScheduled(new Date());

      expect(result.count).toBe(1);
      expect(result.published.map((p) => p.id)).toEqual(["p1"]);
    });

    it("returns count 0 without a re-query when every scheduled post lost eligibility before updateMany", async () => {
      // 全部候選文章在原子重驗 updateMany 命中前皆已喪失資格（例如全被取消排程），
      // updateResult.count 為 0，應直接回傳空結果而不再發出第二次 findMany。
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        { ...ready, id: "p1", slug: "s1", publishedAt: new Date() },
        { ...ready, id: "p2", slug: "s2", publishedAt: new Date() },
      ]);
      (prisma.post.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 });

      const result = await postRepositoryPrisma.publishDueScheduled(new Date());

      expect(result).toEqual({ count: 0, published: [] });
      expect(prisma.post.findMany).toHaveBeenCalledTimes(1);
    });
  });

  describe("listForExport", () => {
    it("returns posts with relations", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await postRepositoryPrisma.listForExport({ orderBy: "createdAtDesc" });
      expect(prisma.post.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { deletedAt: null },
          include: expect.objectContaining({
            categories: expect.anything(),
            tags: expect.anything(),
          }),
          orderBy: { createdAt: "desc" },
        })
      );
    });

    it("includes both allowRawHtml and showRawHtmlToc in each mapped record", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        {
          slug: "p1",
          title: "Post 1",
          excerpt: "e",
          content: "c",
          coverImage: null,
          readingTime: null,
          featured: false,
          allowRawHtml: true,
          showRawHtmlToc: true,
          type: "ARTICLE",
          status: "PUBLISHED",
          publishedAt: null,
          seoTitle: null,
          seoDescription: null,
          ogImage: null,
          categories: [],
          tags: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const result = await postRepositoryPrisma.listForExport({ orderBy: "createdAtDesc" });

      expect(result[0].allowRawHtml).toBe(true);
      expect(result[0].showRawHtmlToc).toBe(true);
    });
  });
});

describe("categoryRepositoryPrisma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listActive", () => {
    it("returns non-deleted categories", async () => {
      (prisma.category.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: "c1", slug: "strategy", name: "策略" },
      ]);
      const result = await categoryRepositoryPrisma.listActive({});
      expect(result).toHaveLength(1);
      expect(prisma.category.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null }),
        })
      );
    });

    it("filters by showInNav when provided", async () => {
      (prisma.category.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await categoryRepositoryPrisma.listActive({ showInNav: true });
      expect(prisma.category.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deletedAt: null,
            showInNav: true,
          }),
        })
      );
    });
  });

  describe("getBySlug", () => {
    it("returns category when found", async () => {
      (prisma.category.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
        id: "c1",
        slug: "strategy",
        name: "策略",
      });
      const result = await categoryRepositoryPrisma.getBySlug("strategy");
      expect(result?.slug).toBe("strategy");
    });

    it("returns null when not found", async () => {
      (prisma.category.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      const result = await categoryRepositoryPrisma.getBySlug("non-existent");
      expect(result).toBeNull();
    });
  });

  describe("softDelete", () => {
    it("sets deletedAt timestamp", async () => {
      (prisma.category.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
      await categoryRepositoryPrisma.softDelete("c1");
      expect(prisma.category.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "c1", deletedAt: null },
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        })
      );
    });
  });
});

describe("tagRepositoryPrisma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listActive", () => {
    it("returns non-deleted tags", async () => {
      (prisma.tag.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: "t1", slug: "design", name: "設計" },
      ]);
      const result = await tagRepositoryPrisma.listActive();
      expect(result).toHaveLength(1);
    });
  });

  describe("findBySlugOrName", () => {
    it("只查詢未刪除的標籤（排除 deletedAt）", async () => {
      (prisma.tag.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: "t1", slug: "design", name: "設計" },
      ]);
      const result = await tagRepositoryPrisma.findBySlugOrName("design");
      expect(result).toHaveLength(1);
      expect(prisma.tag.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deletedAt: null,
            OR: expect.arrayContaining([
              expect.objectContaining({ slug: "design" }),
              expect.objectContaining({ name: "design" }),
            ]),
          }),
        })
      );
    });
  });

  describe("softDelete", () => {
    it("sets deletedAt timestamp", async () => {
      (prisma.tag.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
      await tagRepositoryPrisma.softDelete("t1");
      expect(prisma.tag.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "t1", deletedAt: null },
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        })
      );
    });
  });
});
