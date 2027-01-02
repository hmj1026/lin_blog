import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { assertReferencedMediaUsable, DeletedMediaReferenceError } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { toolsUseCases } from "@/modules/tools";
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
    const labels = async (uploadId: string) =>
      (await mediaReferenceRepositoryPrisma.listStructuredReferences(uploadId)).map(({ label }) => label);
    expect(await labels(inPost.id)).toEqual(["文章內文：文章（手機版圖片）"]);
    expect(await labels(inDraft.id)).toEqual(["未發布的變更內文：文章（手機版圖片）"]);
    expect(await labels(desktop.id)).toEqual(["文章內文：文章", "未發布的變更內文：文章"]);
    // 頁面草稿以 JSON 比對，引號經過跳脫
    await prisma.pageDraft.create({ data: { page: "about", baseRevision: 0, content: { aboutContent: content(desktop.id, inPost.id) } } });
    expect(await labels(inPost.id)).toContain("關於我草稿內容（手機版圖片）");
    expect(await prisma.upload.count({ where: { deletedAt: null } })).toBe(3);
  });

  it("手機版圖片已刪除時，寫入內文與一般圖片一樣被拒絕", async () => {
    const [desktop, mobile] = await Promise.all(["d.png", "m.png"].map(upload));
    await prisma.upload.update({ where: { id: mobile.id }, data: { deletedAt: new Date() } });

    await expect(prisma.$transaction((tx) => assertReferencedMediaUsable(tx, [content(desktop.id, mobile.id)])))
      .rejects.toThrow(DeletedMediaReferenceError);
  });
});

describe("工具圖片引用（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("工具與草稿的內文、手機版及分享圖片都擋下刪除", async () => {
    const images = await Promise.all(["tool-d.png", "tool-m.png", "tool-og.png", "draft-d.png", "draft-m.png", "draft-og.png"].map(upload));
    const src = (index: number) => `/api/files/${images[index].id}`;
    const tool = await prisma.tool.create({ data: {
      slug: "tool", kind: "ARTICLE",
      content: { name: "工具名稱", html: content(images[0].id, images[1].id), ogImage: src(2) },
    } });
    await prisma.toolDraft.create({ data: {
      toolId: tool.id, baseRevision: 0,
      content: { slug: "tool", content: { name: "草稿名稱", html: content(images[3].id, images[4].id), ogImage: src(5) } },
    } });
    for (const [index, image] of images.entries()) {
      expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(image.id)).toMatchObject({ ok: false, reason: "referenced" });
      // 草稿引用的圖片顯示草稿的工具名稱
      expect((await mediaReferenceRepositoryPrisma.listStructuredReferences(image.id)).map(({ label }) => label).join())
        .toContain(index < 3 ? "工具名稱" : "草稿名稱");
    }
    expect((await mediaReferenceRepositoryPrisma.listStructuredReferences(images[1].id))[0].label).toContain("手機版圖片");
    expect((await mediaReferenceRepositoryPrisma.listStructuredReferences(images[4].id))[0].label).toContain("手機版圖片");
  });

  it("已刪除工具的圖片引用不阻擋媒體刪除", async () => {
    const image = await upload("soft-deleted-tool.png");
    const draftImage = await upload("soft-deleted-tool-draft.png");
    const tool = await toolsUseCases.create({
      slug: "soft-deleted-tool", kind: "ARTICLE", calculatorKey: null,
      content: {
        name: "工具名稱", summary: "摘要", whenToUse: "需要時", next: { type: "none" },
        seoTitle: "", seoDescription: "", ogImage: "", html: `<img src="/api/files/${image.id}">`,
      },
    });
    await prisma.toolDraft.create({ data: {
      toolId: tool.id, baseRevision: 0,
      content: { slug: "soft-deleted-tool", content: { name: "草稿名稱", html: `<img src="/api/files/${draftImage.id}">` } },
    } });

    expect(await mediaReferenceRepositoryPrisma.listStructuredReferences(image.id)).not.toEqual([]);
    expect(await mediaReferenceRepositoryPrisma.listStructuredReferences(draftImage.id)).not.toEqual([]);

    await toolsUseCases.remove(tool.id);

    expect(await mediaReferenceRepositoryPrisma.listStructuredReferences(image.id)).toEqual([]);
    expect(await mediaReferenceRepositoryPrisma.listStructuredReferences(draftImage.id)).toEqual([]);
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(image.id)).toEqual({ ok: true });
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(draftImage.id)).toEqual({ ok: true });
  });
});
