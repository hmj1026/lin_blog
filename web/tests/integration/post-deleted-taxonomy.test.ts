import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PostStatus, type PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { postRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/post.repository.prisma";

/** 分類與標籤刪除後，讀文章時不應再出現；復原後則應回到原本的文章。 */
describe("文章的已刪除分類與標籤", () => {
  let prisma: PrismaClient;
  let postId: string;
  const live = { categories: [{ slug: "live-category" }], tags: [{ slug: "live-tag" }] };

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    const post = await prisma.post.create({
      data: {
        slug: "hello",
        title: "文章",
        excerpt: "摘要",
        content: "<p>內容</p>",
        status: PostStatus.PUBLISHED,
        publishedAt: new Date("2026-01-01T00:00:00.000Z"),
        categories: { create: [
          { slug: "trashed-category", name: "已刪除分類", deletedAt: new Date() },
          { slug: "live-category", name: "使用中分類" },
        ] },
        tags: { create: [
          { slug: "trashed-tag", name: "已刪除標籤", deletedAt: new Date() },
          { slug: "live-tag", name: "使用中標籤" },
        ] },
      },
    });
    postId = post.id;
  });

  afterAll(async () => prisma.$disconnect());

  const reads: Array<[string, () => Promise<unknown>]> = [
    ["公開列表（含 RSS）", async () => (await postRepositoryPrisma.listPublished())[0]],
    ["分頁列表", async () => (await postRepositoryPrisma.listPublishedPaginated({ page: 1, pageSize: 10 })).data[0]],
    ["後台列表", async () => (await postRepositoryPrisma.listForAdmin({ deleted: false, sort: "created-desc", page: 1, pageSize: 10 })).data[0]],
    ["以代稱讀取", () => postRepositoryPrisma.getBySlug("hello")],
    ["以 id 讀取", () => postRepositoryPrisma.getById(postId)],
    ["匯出", async () => (await postRepositoryPrisma.listForExport({}))[0]],
  ];

  it.each(reads)("%s只回傳使用中的分類與標籤", async (_name, read) => {
    const post = (await read()) as typeof live;

    expect({
      categories: post.categories.map(({ slug }) => ({ slug })),
      tags: post.tags.map(({ slug }) => ({ slug })),
    }).toEqual(live);
  });

  async function slugsAfterRestore() {
    await prisma.category.updateMany({ data: { deletedAt: null } });
    await prisma.tag.updateMany({ data: { deletedAt: null } });
    const post = await prisma.post.findUniqueOrThrow({ where: { id: postId }, include: { categories: true, tags: true } });
    return [...post.categories, ...post.tags].map(({ slug }) => slug).sort();
  }

  it("儲存文章後再復原分類與標籤，文章仍屬於它們", async () => {
    const post = await postRepositoryPrisma.getById(postId);
    const update = { ...post!, categoryIds: post!.categories.map(({ id }) => id), tagIds: post!.tags.map(({ id }) => id) };

    const saved = await postRepositoryPrisma.updateWithVersion({
      id: postId,
      expectedUpdatedAt: post!.updatedAt,
      version: { title: post!.title, excerpt: post!.excerpt, content: post!.content },
      update,
    });
    await postRepositoryPrisma.setFeatured(postId, true);

    expect(saved.ok).toBe(true);
    expect(await slugsAfterRestore()).toEqual(["live-category", "live-tag", "trashed-category", "trashed-tag"]);
  });

  it("換掉使用中的分類與標籤後，復原不會把舊的加回來", async () => {
    const next = await prisma.category.create({ data: { slug: "next-category", name: "新分類" } });
    const post = await postRepositoryPrisma.getById(postId);
    const saved = await postRepositoryPrisma.updateWithVersion({
      id: postId,
      expectedUpdatedAt: post!.updatedAt,
      version: { title: post!.title, excerpt: post!.excerpt, content: post!.content },
      update: { ...post!, categoryIds: [next.id], tagIds: [] },
    });

    expect(saved.ok).toBe(true);
    expect(await slugsAfterRestore()).toEqual(["next-category", "trashed-category", "trashed-tag"]);
  });
});
