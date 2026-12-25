import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

const prisma = createTestPrismaClient();
const root = path.resolve(__dirname, "../..");

const keysOf = async (roleKey: string) => (await prisma.rolePermission.findMany({ where: { role: { key: roleKey } } }))
  .map(({ permissionKey }) => permissionKey).sort();

describe("pages:draft 權限佈建（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("升級只授予管理者，可重複執行，其他角色不變", async () => {
    for (const key of ["ADMIN", "EDITOR"]) await prisma.role.create({ data: { key, name: key } });
    await prisma.permissionVersion.create({ data: { id: "global", value: 1 } });
    const statements = readFileSync(path.join(root, "prisma/migrations/20261225020100_provision_pages_draft_permission/migration.sql"), "utf8")
      .replace(/^--.*$/gm, "").split(";").map((sql) => sql.trim()).filter(Boolean);
    for (let run = 0; run < 2; run++) for (const sql of statements) await prisma.$executeRawUnsafe(sql);

    expect(await keysOf("ADMIN")).toEqual(["pages:draft"]);
    expect(await keysOf("EDITOR")).toEqual([]);
    expect((await prisma.permissionVersion.findUniqueOrThrow({ where: { id: "global" } })).value).toBe(3);
  });

  it("新安裝的編輯者可管理分類、標籤與頁面草稿，但不能發布", async () => {
    execFileSync("node", ["scripts/init-admin.js"], { cwd: root, env: { ...process.env, DATABASE_URL: resolveTestDatabaseUrl() } });

    expect(await keysOf("EDITOR")).toEqual([
      "admin:access", "analytics:view", "categories:manage", "pages:draft", "posts:write", "tags:manage", "uploads:write",
    ]);
    expect(await keysOf("ADMIN")).toContain("pages:draft");
  });
});
