import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildSlugRedirects, resolveSlugRedirect } from "@/modules/posts/domain/slug-redirects";
import { loadSlugRedirectSources } from "@/modules/posts/infrastructure/prisma/slug-history";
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

  it.each([" 社群與內容 ", "\u3000社群與內容\u3000", "\t社群與內容\n"])("名稱前後有空白（%j）也視為同名", async (name) => {
    await prisma.category.create({ data: { name, slug: "social" } });
    await migrate();
    const result = await rows();
    expect(result).toHaveLength(3);
    expect(result.filter((row) => row.name.trim() === "社群與內容")).toHaveLength(1);
  });

  it("同名舊代稱已轉址到其他分類時不新增，原轉址不變", async () => {
    const renamed = await prisma.category.create({ data: { name: "社群經營", slug: "social" } });
    await prisma.slugHistory.create({ data: { resourceType: "CATEGORY", slug: "社群與內容", resourceId: renamed.id } });
    // 其他資源的同名舊代稱不影響分類
    await prisma.slugHistory.create({ data: { resourceType: "TAG", slug: "品牌與設計", resourceId: "tag" } });
    const redirect = async () => resolveSlugRedirect(
      buildSlugRedirects(await loadSlugRedirectSources()), { section: "category", key: "社群與內容" }, new URLSearchParams(),
    );
    const before = await redirect();
    expect(before).toBe("/category/social");

    await migrate();

    expect(await redirect()).toBe(before);
    expect((await rows()).map((row) => row.slug).sort()).toEqual(["social", "品牌與設計", "生活靈感"].sort());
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
