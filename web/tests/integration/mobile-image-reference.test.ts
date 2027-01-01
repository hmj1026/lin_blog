import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { assertReferencedMediaUsable, DeletedMediaReferenceError } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();

const upload = (name: string) => prisma.upload.create({ data: { originalName: name, storageKey: name, mimeType: "image/png", size: 1 } });
const content = (desktop: string, mobile: string) =>
  sanitizeContentByMode(`<img src="/api/files/${desktop}" data-mobile-src="/api/files/${mobile}">`, false);

describe("手機版圖片算使用中（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("文章與未發布變更只在手機版引用時，仍擋下刪除", async () => {
    const [desktop, inPost, inDraft] = await Promise.all(["d.png", "m1.png", "m2.png"].map(upload));
    const post = { slug: "p", title: "文章", excerpt: "摘要" };
    const { id } = await prisma.post.create({ data: { ...post, content: content(desktop.id, inPost.id), status: "PUBLISHED" } });
    await prisma.postDraft.create({ data: {
      ...post, content: content(desktop.id, inDraft.id), postId: id, allowRawHtml: false, showRawHtmlToc: false, type: "ARTICLE",
      metrics: [], brandPublic: false, basePublicUpdatedAt: new Date(),
    } });

    for (const { id: uploadId } of [inPost, inDraft]) {
      expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(uploadId)).toMatchObject({ ok: false, reason: "referenced" });
    }
    expect(await prisma.upload.count({ where: { deletedAt: null } })).toBe(3);
  });

  it("手機版圖片已刪除時，寫入內文與一般圖片一樣被拒絕", async () => {
    const [desktop, mobile] = await Promise.all(["d.png", "m.png"].map(upload));
    await prisma.upload.update({ where: { id: mobile.id }, data: { deletedAt: new Date() } });

    await expect(prisma.$transaction((tx) => assertReferencedMediaUsable(tx, [content(desktop.id, mobile.id)])))
      .rejects.toThrow(DeletedMediaReferenceError);
  });
});
