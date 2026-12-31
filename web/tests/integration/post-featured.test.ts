import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const past = new Date("2026-01-01T00:00:00Z");
const featured = async () => (await postsUseCases.listPublishedPosts({ featured: true })).map(({ slug }) => slug);

describe("精選切換（資料庫）", () => {
  const create = (status: "PUBLISHED" | "DRAFT") => db.post.create({ data: {
    slug: "post", title: "文章", excerpt: "摘要", content: "內文", status, publishedAt: past, updatedAt: past,
  } });
  const stored = (id: string) => db.post.findUniqueOrThrow({ where: { id } });

  it("立即反映在公開列表，公開內容的更新時間不變，不建版本", async () => {
    const { id } = await create("PUBLISHED");
    expect(await featured()).toEqual([]);

    await postsUseCases.setPostFeatured(id, true);
    expect(await featured()).toEqual(["post"]);
    expect((await stored(id)).updatedAt).toEqual(past);

    await postsUseCases.setPostFeatured(id, false);
    expect(await featured()).toEqual([]);
    expect((await stored(id)).updatedAt).toEqual(past);
    expect(await db.postVersion.count()).toBe(0);
  });

  it("未公開文章的編輯頁會一併儲存精選，切換後更新時間改變，先前開啟的編輯頁才察覺得到", async () => {
    const { id } = await create("DRAFT");
    await postsUseCases.setPostFeatured(id, true);
    expect(await stored(id)).toMatchObject({ featured: true });
    expect((await stored(id)).updatedAt.getTime()).toBeGreaterThan(past.getTime());
  });
});
