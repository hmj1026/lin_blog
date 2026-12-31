import { afterAll, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

it("較新的異分類、僅同標籤、僅同隱藏或已刪分類、案例和未公開文章都不佔名額", async () => {
  await truncateAll(db);
  const now = new Date();
  const categories = await Promise.all(["a", "b", "hidden", "removed", "other"].map(slug =>
    db.category.create({ data: {
      slug, name: slug, purpose: slug === "hidden" ? "HIDDEN" : "PROFESSIONAL",
      deletedAt: slug === "removed" ? now : null,
    } })
  ));
  const tag = await db.tag.create({ data: { slug: "tag", name: "標籤" } });
  const rows = ["self", "other", "tag", "hidden", "removed", "case", "future", "draft", "deleted", "new", "middle", "old", "last"];
  for (const [i, slug] of rows.entries()) {
    const ids = slug === "self" ? categories.slice(0, 4)
      : [categories.find(c => c.slug === slug) ?? categories[slug === "middle" ? 1 : 0]];
    await db.post.create({ data: {
      slug, title: slug, excerpt: "摘要", content: "內文", type: slug === "case" ? "CASE" : "ARTICLE",
      status: slug === "draft" ? "DRAFT" : "PUBLISHED", deletedAt: slug === "deleted" ? now : null,
      publishedAt: new Date(now.getTime() + (slug === "future" ? 86400000 : -i * 1000)),
      categories: { connect: slug === "tag" ? [] : ids.map(({ id }) => ({ id })) },
      tags: { connect: ["self", "tag"].includes(slug) ? [{ id: tag.id }] : [] },
    } });
  }
  const post = { slug: "self", categories: categories.slice(0, 4) };
  const results = await postsUseCases.listSameCategoryPosts({ post, take: 3 });
  expect(results.map(row => row.slug)).toEqual(["new", "middle", "old"]);
});
