import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const SQL = readFileSync("prisma/migrations/20261225090000_reassign_posts_of_deleted_categories/migration.sql", "utf8");
const migrate = () => prisma.$executeRawUnsafe(SQL);
const deletedAt = new Date("2026-01-01T00:00:00Z");

const category = (slug: string, deleted = false) =>
  prisma.category.create({ data: { slug, name: slug, deletedAt: deleted ? deletedAt : null } });
const post = (slug: string, categories: string[], data: { status?: "DRAFT" | "PUBLISHED"; deletedAt?: Date } = {}) =>
  prisma.post.create({
    data: { slug, title: slug, excerpt: "摘要", content: `<p>${slug}</p>`, ...data, categories: { connect: categories.map((name) => ({ slug: name })) } },
  });
const slugsOf = async (id: string) => (await prisma.post.findUniqueOrThrow({
  where: { id }, select: { categories: { select: { slug: true } } },
})).categories.map((item) => item.slug).sort();
/** 文章本身的所有欄位，不含分類關聯。 */
const allPosts = () => prisma.post.findMany({ orderBy: { id: "asc" } });

describe("只掛在已刪除分類的文章補上接續分類", () => {
  beforeEach(async () => {
    await truncateAll(prisma);
    await category("策略", true);
    await category("社群", true);
    await category("設計", true);
    await category("行銷策略");
  });
  afterAll(() => prisma.$disconnect());

  it("補上對應分類，文章內容與原關聯都不變；重複執行結果相同", async () => {
    await category("社群與內容");
    const strategy = await post("strategy", ["策略"], { status: "PUBLISHED" });
    const social = await post("social", ["社群"]);
    const both = await post("both", ["策略", "社群"]);
    const before = await allPosts();

    await migrate();
    await migrate();

    expect(await slugsOf(strategy.id)).toEqual(["策略", "行銷策略"].sort());
    expect(await slugsOf(social.id)).toEqual(["社群", "社群與內容"].sort());
    expect(await slugsOf(both.id)).toEqual(["社群", "社群與內容", "策略", "行銷策略"].sort());
    expect(await allPosts()).toEqual(before);
  });

  it("已有使用中分類、沒有分類、其他已刪除分類或在垃圾桶的文章都不處理", async () => {
    await category("數位廣告");
    const kept = await post("kept", ["策略", "數位廣告"]);
    const none = await post("none", []);
    const design = await post("design", ["設計"]);
    const trashed = await post("trashed", ["策略"], { deletedAt });
    await migrate();
    expect(await slugsOf(kept.id)).toEqual(["數位廣告", "策略"].sort());
    expect(await slugsOf(none.id)).toEqual([]);
    expect(await slugsOf(design.id)).toEqual(["設計"]);
    expect(await slugsOf(trashed.id)).toEqual(["策略"]);
  });

  it("來源分類仍在使用，或目標分類不存在、已刪除時跳過", async () => {
    await prisma.category.update({ where: { slug: "策略" }, data: { deletedAt: null } });
    const active = await post("active", ["策略"]);
    const missing = await post("missing", ["社群"]);
    await migrate();
    expect(await slugsOf(active.id)).toEqual(["策略"]);
    expect(await slugsOf(missing.id)).toEqual(["社群"]);

    await category("社群與內容", true);
    await migrate();
    expect(await slugsOf(missing.id)).toEqual(["社群"]);
  });
});
