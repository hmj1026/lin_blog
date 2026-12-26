import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

/** 讓 migration 建出的資料庫符合 schema.prisma 還需要的 SQL。 */
function missingStatements(): string[] {
  const script = execFileSync(
    "node_modules/.bin/prisma",
    ["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script"],
    { encoding: "utf8", env: { ...process.env, DATABASE_URL: resolveTestDatabaseUrl() } }
  );
  return script
    .split("\n")
    .filter((line) => /^(ALTER|CREATE|DROP)\b/.test(line));
}

describe("migration 與 schema.prisma", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  afterAll(async () => prisma.$disconnect());

  it("套用全部 migration 後，結構與 schema.prisma 一致", () => {
    expect(missingStatements()).toEqual([]);
  });

  it("關聯表仍是 Prisma 5 的唯一索引時改為主鍵並保留資料，重複執行不變", async () => {
    const sql = readFileSync("prisma/migrations/20261223130000_join_table_primary_keys/migration.sql", "utf8");
    await prisma.$transaction(async (tx) => {
      for (const table of ["_PostCategories", "_PostTags"]) {
        await tx.$executeRawUnsafe(`CREATE TEMP TABLE "${table}" ("A" TEXT NOT NULL, "B" TEXT NOT NULL) ON COMMIT DROP`);
        await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX "${table}_AB_unique" ON "${table}"("A", "B")`);
        await tx.$executeRawUnsafe(`INSERT INTO "${table}" VALUES ('post', 'first'), ('post', 'second')`);
      }
      for (let replay = 0; replay < 2; replay++) {
        await tx.$executeRawUnsafe(sql);
        expect(await tx.$queryRaw`
          SELECT "tablename", "indexname" FROM pg_indexes
          WHERE "schemaname" = (SELECT "nspname" FROM pg_namespace WHERE "oid" = pg_my_temp_schema())
          ORDER BY "tablename"
        `).toEqual([
          { tablename: "_PostCategories", indexname: "_PostCategories_AB_pkey" },
          { tablename: "_PostTags", indexname: "_PostTags_AB_pkey" },
        ]);
      }
      expect(await tx.$queryRaw`SELECT "A", "B" FROM "_PostTags" ORDER BY "B"`).toEqual([
        { A: "post", B: "first" }, { A: "post", B: "second" },
      ]);
    });
  });
});
