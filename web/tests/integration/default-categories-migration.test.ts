import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const SQL = readFileSync("prisma/migrations/20261225050000_add_default_categories/migration.sql", "utf8");

/** 重新執行 migration 的每一段新增。 */
async function migrate() {
  const statements = SQL.replace(/^--.*$/gm, "").split(";").map((statement) => statement.trim()).filter(Boolean);
  for (const statement of statements) await prisma.$executeRawUnsafe(statement);
}

const rows = () => prisma.category.findMany({
  orderBy: { name: "asc" }, select: { name: true, slug: true, purpose: true, deletedAt: true, showInNav: true },
});
const DEFAULTS = [["品牌與設計", "PROFESSIONAL"], ["生活靈感", "LIFE"], ["社群與內容", "PROFESSIONAL"]] as const;
const added = (name: string, purpose: string) => ({ name, slug: name, purpose, deletedAt: null, showInNav: false });

describe("補上缺少的分類", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("空資料庫新增三個分類，名稱同時作為 slug；重複執行不再新增", async () => {
    await migrate();
    await migrate();
    const result = await rows();
    expect(result).toHaveLength(3);
    for (const [name, purpose] of DEFAULTS) expect(result).toContainEqual(added(name, purpose));
  });

  it.each([
    ["已有同名", { name: "社群與內容", slug: "social" }],
    ["已有同 slug", { name: "社群經營", slug: "社群與內容" }],
    ["同名分類已刪除", { name: "社群與內容", slug: "social", deletedAt: new Date("2026-01-01T00:00:00Z") }],
  ])("%s時保持原狀，不建立重複項目", async (_name, data) => {
    const existing = await prisma.category.create({ data: { ...data, purpose: "HIDDEN", showInNav: true } });
    await migrate();
    expect(await prisma.category.findUniqueOrThrow({ where: { id: existing.id } })).toEqual(existing);
    const result = await rows();
    expect(result).toHaveLength(3);
    expect(result.filter((row) => row.name === "社群與內容" || row.slug === "社群與內容")).toHaveLength(1);
  });
});
