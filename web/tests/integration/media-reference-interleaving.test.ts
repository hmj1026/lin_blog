import type { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const prisma = createTestPrismaClient();

const writers: Array<[string, (tx: Prisma.TransactionClient, src: string) => Promise<unknown>]> = [
  ["草稿", (tx, src) => tx.pageDraft.create({ data: { page: "about", baseRevision: 0, content: { aboutContent: `<img src="${src}">` } } })],
  ["未發布的文章變更", async (tx, src) => {
    const post = { slug: "p", title: "文章", excerpt: "摘要", content: "內文" };
    const { id } = await tx.post.create({ data: { ...post, status: "PUBLISHED" } });
    return tx.postDraft.create({ data: {
      ...post, postId: id, coverImage: src, allowRawHtml: false, showRawHtmlToc: false, type: "ARTICLE",
      metrics: [], brandPublic: false, basePublicUpdatedAt: new Date(),
    } });
  }],
  ["文章", (tx, src) => tx.post.create({ data: { slug: "p", title: "文章", excerpt: "摘要", content: `<img src="${src}">` } })],
  ["垃圾桶文章", (tx, src) => tx.post.create({ data: { slug: "p", title: "文章", excerpt: "摘要", content: `<img src="${src}">`, deletedAt: new Date() } })],
];

describe("媒體刪除與引用寫入交錯（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("兩次同時刪除只有一次成功，另一次回衝突", async () => {
    const upload = await prisma.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });
    let deletions: Promise<Array<{ ok: boolean; reason?: string }>> | undefined;

    await prisma.$transaction(async (tx) => {
      await lockMediaReferencesShared(tx);
      deletions = Promise.all([1, 2].map(() => mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload.id)));
      await waitUntilBlocked(tx, 2);
    });

    expect((await deletions!).sort((a, b) => Number(b.ok) - Number(a.ok))).toEqual([{ ok: true }, { ok: false, reason: "conflict" }]);
  });

  it.each(writers)("刪除方等鎖期間%s提交的引用仍會擋下刪除", async (_name, write) => {
    const upload = await prisma.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });
    let deletion: ReturnType<typeof mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced> | undefined;

    await prisma.$transaction(async (tx) => {
      await lockMediaReferencesShared(tx);
      await write(tx, `/api/files/${upload.id}`);
      deletion = mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload.id);
      // 刪除方已走到鎖前，引用此時尚未提交
      await waitUntilBlocked(tx);
    });

    expect(await deletion).toMatchObject({ ok: false, reason: "referenced" });
    expect(await prisma.upload.findUniqueOrThrow({ where: { id: upload.id } })).toMatchObject({ deletedAt: null });
  });
});
