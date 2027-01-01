import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

vi.mock("@/lib/db", () => {
  // 交易客戶端沿用同一組 mock，讓 collectReferences 在交易內外行為一致。
  const client = {
    post: { findMany: vi.fn() },
    siteSetting: { findMany: vi.fn() },
    siteAppearance: { findUnique: vi.fn().mockResolvedValue(null) },
    sitePage: { findMany: vi.fn().mockResolvedValue([]) },
    pageDraft: { findMany: vi.fn().mockResolvedValue([]) },
    postDraft: { findMany: vi.fn().mockResolvedValue([]) },
    postVersion: { findMany: vi.fn().mockResolvedValue([]) },
    tool: { findMany: vi.fn().mockResolvedValue([]) },
    toolDraft: { findMany: vi.fn().mockResolvedValue([]) },
    upload: { updateMany: vi.fn() },
    $executeRaw: vi.fn(),
  };
  return {
    prisma: {
      ...client,
      $transaction: vi.fn(async (fn: (tx: typeof client) => unknown) => fn(client)),
    },
  };
});

import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";

describe("mediaReferenceRepositoryPrisma", () => {
  beforeEach(() => vi.clearAllMocks());

  it("回傳文章 HTML 的精確媒體引用", async () => {
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "post-1", title: "首頁", coverImage: null, ogImage: null, allowRawHtml: false, content: '<img src="/api/files/up-1">' },
    ]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const result = await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1");

    expect(result).toContainEqual(expect.objectContaining({ resourceId: "post-1", field: "content", certainty: "exact" }));
    expect(prisma.post.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: expect.arrayContaining([{ content: { contains: "up-1" } }]) }),
    }));
  });

  it("將只含媒體 ID 的 Raw HTML 候選標示為需人工檢查", async () => {
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "post-2", title: "嵌入碼", coverImage: null, ogImage: null, allowRawHtml: true, content: '<custom-media data-id="up-1" />' },
    ]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    await expect(mediaReferenceRepositoryPrisma.listStructuredReferences("up-1")).resolves.toContainEqual(
      expect.objectContaining({ resourceId: "post-2", field: "content", certainty: "manual-review", label: expect.stringContaining("人工檢查") }),
    );
  });

  it("引用檢查不以 deletedAt 過濾，涵蓋垃圾桶文章", async () => {
    // 垃圾桶文章仍可還原，其引用必須納入，否則刪除媒體會讓還原後 URL 失效。
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1");

    const whereArg = (prisma.post.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where;
    expect(whereArg).not.toHaveProperty("deletedAt");
  });

  it("回傳站點 Hero 與關於頁內容的媒體引用", async () => {
    // aboutContent 內嵌圖片與 heroImage 同屬站點設定引用，刪除前都必須納入檢查，
    // 否則公開 /about 引用的 /api/files/<id> 會在刪除後 404。
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { key: "default", heroImage: "/api/files/up-1", aboutContent: '<img src="/api/files/up-1">' },
    ]);

    const result = await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1");

    expect(result).toContainEqual(expect.objectContaining({ resourceType: "site-setting", field: "heroImage", certainty: "exact" }));
    expect(result).toContainEqual(expect.objectContaining({ resourceType: "site-setting", field: "aboutContent", certainty: "exact" }));
    expect(prisma.siteSetting.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ heroImage: "/api/files/up-1" }, { authorAvatar: "/api/files/up-1" }, { brandLogo: "/api/files/up-1" }, { aboutPortrait: "/api/files/up-1" }, { aboutContent: { contains: "up-1" } }] },
    }));
  });

  it("關於頁內容僅含裸媒體 ID 時標示為需人工檢查", async () => {
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { key: "default", heroImage: null, aboutContent: 'ref: up-1' },
    ]);

    await expect(mediaReferenceRepositoryPrisma.listStructuredReferences("up-1")).resolves.toContainEqual(
      expect.objectContaining({ field: "aboutContent", certainty: "manual-review" }),
    );
  });

  it("softDeleteUploadIfUnreferenced 於無引用時在交易內軟刪除", async () => {
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.upload.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });

    await expect(mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced("up-1")).resolves.toEqual({ ok: true });
    expect(prisma.upload.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "up-1", deletedAt: null } }));
  });

  it("softDeleteUploadIfUnreferenced 於仍有引用時不刪除並回報 referenced", async () => {
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "post-1", title: "首頁", coverImage: "/api/files/up-1", ogImage: null, allowRawHtml: false, content: "" },
    ]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const result = await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced("up-1");

    expect(result).toEqual(expect.objectContaining({ ok: false, reason: "referenced" }));
    expect(prisma.upload.updateMany).not.toHaveBeenCalled();
  });

  it("softDeleteUploadIfUnreferenced 於僅 manual-review 候選時放行刪除 (C3)", async () => {
    // 內文僅含裸 id（非完整 /api/files/up-1）且允許 Raw HTML → certainty manual-review；
    // 低確定性候選不得硬阻擋，交易內應放行軟刪除。
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "post-2", title: "嵌入碼", coverImage: null, ogImage: null, allowRawHtml: true, content: '<custom-media data-id="up-1" />' },
    ]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.upload.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });

    const result = await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced("up-1");

    expect(result).toEqual({ ok: true });
    expect(prisma.upload.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "up-1", deletedAt: null } }));
  });

  it("softDeleteUploadIfUnreferenced 於引用查詢前先取得排他 advisory lock", async () => {
    // 引用寫入方（文章／站點設定）只走預設隔離層級，不參與 SSI；
    // 刪除方必須先取得排他 advisory lock，與引用寫入方的共享鎖互斥，關閉競態。
    (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.siteSetting.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (prisma.upload.updateMany as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 });

    await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced("up-1");

    const raw = prisma.$executeRaw as ReturnType<typeof vi.fn>;
    const sql = raw.mock.calls.map((call) => (call[0] as readonly string[]).join("?")).join("\n");
    expect(sql).toContain("pg_advisory_xact_lock(");
    expect(raw.mock.invocationCallOrder[0]).toBeLessThan(
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0],
    );
  });

  it("softDeleteUploadIfUnreferenced 於並行寫入衝突（P2034）回報 conflict", async () => {
    (prisma.$transaction as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("write conflict", { code: "P2034", clientVersion: "5.22.0" }),
    );

    const result = await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced("up-1");

    expect(result).toEqual({ ok: false, reason: "conflict" });
  });
});

it.each([
  ["homepage", '{"image":"/api/files/up-1"}', "exact", "首頁草稿內容"],
  ["about", '{"aboutContent":"ref: up-1"}', "manual-review", "關於我草稿內容可能引用（需人工檢查）"],
  ["collaboration", '{"content":"<img src=/api/files/up-1>"}', "exact", "合作邀約草稿內容"],
])("媒體庫保護 %s 草稿的引用", async (page, content, certainty, label) => {
  vi.mocked(prisma.post.findMany).mockResolvedValue([]);
  vi.mocked(prisma.siteSetting.findMany).mockResolvedValue([]);
  vi.mocked(prisma.pageDraft.findMany).mockResolvedValueOnce([{ page, content: JSON.parse(content) } as never]);
  expect(await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1")).toContainEqual(
    { resourceType: "page-draft", resourceId: page, field: "draftContent", certainty, label },
  );
});

it("只含媒體識別碼的未發布變更標示為需人工檢查，並指出文章", async () => {
  vi.mocked(prisma.post.findMany).mockResolvedValue([]);
  vi.mocked(prisma.siteSetting.findMany).mockResolvedValue([]);
  vi.mocked(prisma.postDraft.findMany).mockResolvedValueOnce([
    { postId: "p1", coverImage: null, ogImage: null, content: '<x data-id="up-1">', post: { title: "文章" } } as never,
  ]);
  expect(await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1")).toEqual([
    { resourceType: "post-draft", resourceId: "p1", field: "content", certainty: "manual-review", label: "未發布的變更內文可能引用：文章（需人工檢查）" },
  ]);
});

it.each(["authorAvatar", "brandLogo", "aboutPortrait"])("媒體庫保護 %s 引用", async (field) => {
  vi.mocked(prisma.post.findMany).mockResolvedValue([]);
  vi.mocked(prisma.siteSetting.findMany).mockResolvedValue([{ key: "default", [field]: "/api/files/up-1" } as never]);
  expect(await mediaReferenceRepositoryPrisma.listStructuredReferences("up-1")).toContainEqual(
    expect.objectContaining({ field, certainty: "exact" }),
  );
});
