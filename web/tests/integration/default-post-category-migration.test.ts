import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const sqlOf = (name: string) => readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8");
const REASSIGN = sqlOf("20261225090000_reassign_posts_of_deleted_categories");
const DEFAULT = sqlOf("20261225100000_default_category_for_uncategorized_posts");
const deletedAt = new Date("2026-01-01T00:00:00Z");

const category = (slug: string, deleted = false) =>
  prisma.category.create({ data: { slug, name: slug, deletedAt: deleted ? deletedAt : null } });
const post = (slug: string, categories: string[], data: { type?: "ARTICLE" | "CASE"; status?: "DRAFT" | "PUBLISHED"; deletedAt?: Date } = {}) =>
  prisma.post.create({
    data: { slug, title: slug, excerpt: "摘要", content: `<p>${slug}</p>`, ...data, categories: { connect: categories.map((name) => ({ slug: name })) } },
  });
const slugsOf = async (id: string) => (await prisma.post.findUniqueOrThrow({
  where: { id }, select: { categories: { select: { slug: true } } },
})).categories.map((item) => item.slug).sort();
/** 文章本身的所有欄位，不含分類關聯。 */
const allPosts = () => prisma.post.findMany({ orderBy: { id: "asc" } });

describe("沒有使用中分類的既有文章預設歸到行銷策略", () => {
  beforeEach(async () => {
    await truncateAll(prisma);
    await category("設計", true);
  });
  afterAll(() => prisma.$disconnect());

  it("依部署順序執行後，正式站的每篇文章都有使用中的分類，文章內容不變", async () => {
    for (const slug of ["行銷策略", "社群與內容", "數位廣告"]) await category(slug);
    for (const slug of ["策略", "社群"]) await category(slug, true);
    const strategy = await post("strategy", ["策略"], { status: "PUBLISHED" });
    const social = await post("social", ["社群"]);
    const none = await post("none", [], { status: "PUBLISHED" });
    const draft = await post("draft", []);
    const design = await post("design", ["設計"]);
    const ads = await post("ads", ["數位廣告"], { status: "PUBLISHED" });
    const before = await allPosts();

    await prisma.$executeRawUnsafe(REASSIGN);
    await prisma.$executeRawUnsafe(DEFAULT);
    await prisma.$executeRawUnsafe(DEFAULT);

    expect(await slugsOf(strategy.id)).toEqual(["策略", "行銷策略"].sort());
    expect(await slugsOf(social.id)).toEqual(["社群", "社群與內容"].sort());
    expect(await slugsOf(none.id)).toEqual(["行銷策略"]);
    expect(await slugsOf(draft.id)).toEqual(["行銷策略"]);
    expect(await slugsOf(design.id)).toEqual(["設計", "行銷策略"].sort());
    expect(await slugsOf(ads.id)).toEqual(["數位廣告"]);
    expect(await allPosts()).toEqual(before);
  });

  it("實戰案例與垃圾桶的文章不處理", async () => {
    await category("行銷策略");
    const study = await post("case", [], { type: "CASE" });
    const trashed = await post("trashed", [], { deletedAt });
    await prisma.$executeRawUnsafe(DEFAULT);
    expect(await slugsOf(study.id)).toEqual([]);
    expect(await slugsOf(trashed.id)).toEqual([]);
  });

  it("沒有使用中的行銷策略時不處理", async () => {
    const none = await post("none", []);
    await prisma.$executeRawUnsafe(DEFAULT);
    await category("行銷策略", true);
    await prisma.$executeRawUnsafe(DEFAULT);
    expect(await slugsOf(none.id)).toEqual([]);
  });
});
