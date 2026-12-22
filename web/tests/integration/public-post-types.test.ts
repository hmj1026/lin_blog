import { postsUseCases } from "@/modules/posts";
import { afterAll, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { postRepositoryPrisma as posts } from "@/modules/posts/infrastructure/prisma/post.repository.prisma";
import { discoveryPostsRepositoryPrisma as discovery } from "@/modules/discovery/infrastructure/prisma/discovery-posts.repository.prisma";
import { discoveryAnalyticsRepositoryPrisma as analytics } from "@/modules/discovery/infrastructure/prisma/discovery-analytics.repository.prisma";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

it("同分類同標籤下，文章與案例分列，搜尋與網站地圖只合併可公開的內容", async () => {
  await truncateAll(db);
  const now = new Date();
  const category = await db.category.create({ data: { slug: "cat", name: "分類" } });
  const tag = await db.tag.create({ data: { slug: "tag", name: "標籤" } });
  for (const slug of ["article", "case", "future", "draft", "deleted"]) {
    const post = await db.post.create({ data: {
      slug, type: slug === "article" ? undefined : "CASE",
      title: "共同標題", excerpt: "摘要", content: "內文",
      status: slug === "draft" ? "DRAFT" : "PUBLISHED",
      publishedAt: slug === "future" ? new Date(now.getTime() + 86400000) : now,
      deletedAt: slug === "deleted" ? now : null,
      categories: { connect: { id: category.id } }, tags: { connect: { id: tag.id } },
    } });
    for (let i = 0; i < (slug === "article" ? 1 : 2); i++) {
      await db.postViewEvent.create({ data: {
        postId: post.id, slug, viewedAt: now, ip: "127.0.0.1", userAgent: "測試",
        deviceType: "DESKTOP", fingerprint: slug + i,
      } });
    }
  }
  const page = { page: 1, pageSize: 10 };
  const filters = { categorySlug: category.slug, tag: tag.slug };
  const slugs = (rows: { slug: string }[]) => rows.map(row => row.slug).sort();
  expect(slugs(await posts.listPublished(filters))).toEqual(["article"]);
  expect(slugs((await posts.listPublishedPaginated({ ...page, ...filters })).data)).toEqual(["article"]);
  expect(slugs((await posts.listPublishedPaginated({ ...page, type: "CASE" })).data)).toEqual(["case"]);
  expect(await posts.countPublished()).toBe(1);
  expect(slugs(await posts.listRelated({
    excludeSlug: "other", categoryIds: [category.id], tagIds: [tag.id], take: 10,
  }))).toEqual(["article"]);
  expect(slugs(await discovery.listLatestPublished({ take: 10, asOf: now }))).toEqual(["article"]);
  expect(slugs(await analytics.listPopularPublishedSince({ since: now, until: now, take: 1 }))).toEqual(["article"]);
  const query = "共同";
  for (const rows of [
    await posts.search({ query }), await posts.listPublishedForSitemap(),
    (await discovery.searchPublished({ query, ...page })).items,
  ]) {
    expect(slugs(rows)).toEqual(["article", "case"]);
    expect(rows.find(row => row.slug === "case")?.type).toBe("CASE");
  }
});

it("改為案例後，還原舊版本、未指定類型的更新和舊封存覆寫都保留案例類型", async () => {
  await truncateAll(db);
  const input = { slug: "example", title: "原標題", excerpt: "摘要", content: "原內容" };
  const { id } = await postsUseCases.createPost(input);
  expect((await posts.getById(id))?.type).toBe("ARTICLE");
  const changed = await postsUseCases.updatePostWithVersion(id, { ...input, type: "CASE", title: "新標題" }, null);
  expect(changed.ok).toBe(true);
  const history = await postsUseCases.listPostVersions(id);
  const restored = await postsUseCases.restorePostVersion(id, history!.versions[0].id);
  expect(restored.ok).toBe(true);
  expect(await posts.getById(id)).toMatchObject({ type: "CASE", title: "原標題" });
  expect((await postsUseCases.updatePostWithVersion(id, input, null)).ok).toBe(true);
  expect((await posts.getById(id))?.type).toBe("CASE");
  const result = await postsUseCases.importPosts({ posts: [input], mode: "overwrite" });
  expect(result.updated).toBe(1);
  expect((await posts.getById(id))?.type).toBe("CASE");
});
