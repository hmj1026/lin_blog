import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const root = path.resolve(__dirname, "../..");

async function seed() {
  const file = path.join(root, "prisma/migrations/20261225070100_seed_case_data/migration.sql");
  const statements = readFileSync(file, "utf8").replace(/^--.*$/gm, "").split(";").map((sql) => sql.trim()).filter(Boolean);
  for (const sql of statements) await prisma.$executeRawUnsafe(sql);
}

const samples = () => prisma.post.findMany({
  where: { slug: { startsWith: "sample-case-" } }, orderBy: { slug: "asc" },
  include: { industry: true, tags: true },
});

describe("實戰案例資料遷移（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("空資料庫：三個產業、三個服務標籤與三篇無作者的草稿範例", async () => {
    await seed();

    expect((await prisma.industry.findMany({ orderBy: { sortOrder: "asc" } })).map(({ slug, name }) => [slug, name]))
      .toEqual([["medical", "醫療服務"], ["travel", "旅遊服務"], ["professional", "專業服務"]]);
    expect((await prisma.tag.findMany()).map(({ name }) => name).sort()).toEqual(["LINE 內容", "SEO／AIO", "社群策略"]);
    const posts = await samples();
    expect(posts).toHaveLength(3);
    for (const post of posts) {
      expect(post).toMatchObject({ type: "CASE", status: "DRAFT", authorId: null, brandName: null, brandPublic: false });
      expect(post.title).toContain("【範例】");
      expect(post.id).toMatch(/^c[^\s-]{8,}$/);
      expect(post.industry?.id).toMatch(/^c[^\s-]{8,}$/);
      expect(post.tags).toHaveLength(1);
      const metrics = post.metrics as Array<{ public: boolean; period: string }>;
      expect(metrics).toHaveLength(3);
      expect(metrics.every((metric) => metric.public === false && metric.period === "待確認")).toBe(true);
    }
  });

  it("訪客在列表、範例網址、產業篩選與網站地圖看不到範例", async () => {
    await seed();

    expect((await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, type: "CASE" })).pagination.total).toBe(0);
    expect(await postsUseCases.getReadablePostBySlug({ slug: "sample-case-medical", allowDraft: false })).toBeNull();
    expect(await postsUseCases.listPublicIndustries()).toEqual([]);
    expect(await postsUseCases.listPublishedForSitemap()).toEqual([]);
  });

  it("同名或同代稱的產業與標籤跳過，範例改連到同名產業", async () => {
    await prisma.industry.create({ data: { slug: "clinic", name: "醫療服務" } });
    await prisma.industry.create({ data: { slug: "travel", name: "旅行業" } });
    await prisma.tag.create({ data: { slug: "seo", name: "SEO／AIO" } });
    await prisma.tag.create({ data: { slug: "line-content", name: "LINE" } });
    await prisma.slugHistory.create({ data: { resourceType: "TAG", slug: "social-strategy", resourceId: "old" } });

    await seed();

    expect((await prisma.industry.findMany()).map(({ slug }) => slug).sort()).toEqual(["clinic", "professional", "travel"]);
    expect((await prisma.tag.findMany()).map(({ slug }) => slug).sort()).toEqual(["line-content", "seo"]);
    const posts = await samples();
    expect(posts.map((post) => [post.slug, post.industry?.slug])).toEqual([
      ["sample-case-medical", "clinic"], ["sample-case-professional", "professional"], ["sample-case-travel", "travel"],
    ]);
  });

  it("標籤名稱前後有空白（含全形）或大小寫不同也視為同名", async () => {
    await prisma.tag.create({ data: { slug: "a", name: "　社群策略 " } });
    await prisma.tag.create({ data: { slug: "b", name: "seo／aio" } });
    await prisma.tag.create({ data: { slug: "c", name: "line 內容\t" } });

    await seed();

    expect((await prisma.tag.findMany()).map(({ slug }) => slug).sort()).toEqual(["a", "b", "c"]);
  });

  it("同名但代稱不同的既有標籤也連到範例案例", async () => {
    await prisma.tag.create({ data: { slug: "seo", name: "　SEO／AIO " } });

    await seed();

    const sample = await prisma.post.findUniqueOrThrow({ where: { slug: "sample-case-medical" }, include: { tags: true } });
    expect(sample.tags.map(({ slug }) => slug)).toEqual(["seo"]);
  });

  it("已刪除的資料不復原、不覆寫，重複套用不新增", async () => {
    await seed();
    await prisma.industry.update({ where: { slug: "medical" }, data: { deletedAt: new Date() } });
    await prisma.tag.update({ where: { slug: "seo-aio" }, data: { deletedAt: new Date() } });
    await prisma.post.update({ where: { slug: "sample-case-medical" }, data: { deletedAt: new Date(), title: "改寫過的標題" } });

    await seed();

    expect(await prisma.industry.count()).toBe(3);
    expect(await prisma.tag.count()).toBe(3);
    expect(await prisma.post.count()).toBe(3);
    const deleted = await prisma.post.findUniqueOrThrow({ where: { slug: "sample-case-medical" } });
    expect(deleted.deletedAt).not.toBeNull();
    expect(deleted.title).toBe("改寫過的標題");
    expect((await prisma.industry.findUniqueOrThrow({ where: { slug: "medical" } })).deletedAt).not.toBeNull();
  });

  it("舊代稱指向其他文章時不建立該篇範例", async () => {
    await prisma.slugHistory.create({ data: { resourceType: "POST", slug: "sample-case-travel", resourceId: "old" } });

    await seed();

    expect((await samples()).map(({ slug }) => slug)).toEqual(["sample-case-medical", "sample-case-professional"]);
  });

  it("既有文章與案例維持原狀", async () => {
    const article = await prisma.post.create({ data: { slug: "old-article", title: "舊文章", excerpt: "摘要", content: "內容", status: "PUBLISHED" } });
    const legacyCase = await prisma.post.create({ data: { slug: "old-case", title: "舊案例", excerpt: "摘要", content: "內容", type: "CASE", status: "PUBLISHED" } });

    await seed();

    for (const before of [article, legacyCase]) {
      expect(await prisma.post.findUniqueOrThrow({ where: { id: before.id } })).toEqual(before);
    }
    expect(legacyCase).toMatchObject({ industryId: null, metrics: [], brandName: null, brandPublic: false });
  });
});
