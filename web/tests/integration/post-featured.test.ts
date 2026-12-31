import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const past = new Date("2026-01-01T00:00:00Z");
const featured = async () => (await postsUseCases.listPublishedPosts({ featured: true })).map(({ slug }) => slug);

describe("精選切換（資料庫）", () => {
  it("立即反映在公開列表並改變更新時間，不建版本", async () => {
    const { id } = await db.post.create({ data: {
      slug: "post", title: "文章", excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: past, updatedAt: past,
    } });
    const stored = () => db.post.findUniqueOrThrow({ where: { id } });
    expect(await featured()).toEqual([]);

    await postsUseCases.setPostFeatured(id, true);

    expect(await featured()).toEqual(["post"]);
    const on = await stored();
    expect(on.updatedAt.getTime()).toBeGreaterThan(past.getTime());

    await db.post.update({ where: { id }, data: { updatedAt: past } });
    await postsUseCases.setPostFeatured(id, false);

    expect(await featured()).toEqual([]);
    expect((await stored()).updatedAt.getTime()).toBeGreaterThan(past.getTime());
    expect(await db.postVersion.count()).toBe(0);
  });
});
