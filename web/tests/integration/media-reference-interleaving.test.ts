import type { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const prisma = createTestPrismaClient();

const writers: Array<[string, (tx: Prisma.TransactionClient, src: string) => Promise<unknown>]> = [
  ["草稿", (tx, src) => tx.pageDraft.create({ data: { page: "about", baseRevision: 0, content: { aboutContent: `<img src="${src}">` } } })],
  ["文章", (tx, src) => tx.post.create({ data: { slug: "p", title: "文章", excerpt: "摘要", content: `<img src="${src}">` } })],
];

describe("媒體刪除與引用寫入交錯（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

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
