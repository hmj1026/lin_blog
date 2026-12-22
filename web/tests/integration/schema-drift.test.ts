import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

/**
 * 文章與分類、標籤的隱含關聯表：migration 建立主鍵，Prisma 5 預期唯一索引。
 * 兩者都保證不重複，正式站是唯一索引，因此不為它新增 migration。
 */
const IMPLICIT_JOIN_TABLE = /"_Post(Categories|Tags)"/;

/** 讓 migration 建出的資料庫符合 schema.prisma 還需要的 SQL，不含上述例外。 */
function missingStatements(): string[] {
  const script = execFileSync(
    "node_modules/.bin/prisma",
    ["migrate", "diff", "--from-url", resolveTestDatabaseUrl(), "--to-schema-datamodel", "prisma/schema.prisma", "--script"],
    { encoding: "utf8" }
  );
  return script
    .split("\n")
    .filter((line) => /^(ALTER|CREATE|DROP)\b/.test(line) && !IMPLICIT_JOIN_TABLE.test(line));
}

describe("migration 與 schema.prisma", () => {
  it("套用全部 migration 後，結構與 schema.prisma 一致", () => {
    expect(missingStatements()).toEqual([]);
  });
});
