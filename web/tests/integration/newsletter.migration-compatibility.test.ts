import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient } from "./helpers/db";

describe("Newsletter additive migration compatibility", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  afterAll(async () => prisma.$disconnect());

  it("leaves legacy status and deadlines unchanged without granting deferred consent", async () => {
    const sql = readFileSync("prisma/migrations/20260905020000_add_newsletter_request_snapshot/migration.sql", "utf8");
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "Subscriber" ("id" TEXT, "status" TEXT, "requestedAt" TIMESTAMP(3)) ON COMMIT DROP');
      await tx.$executeRawUnsafe(`INSERT INTO "Subscriber" VALUES ('legacy-pending', 'PENDING', '2026-09-05'), ('legacy-confirmed', 'CONFIRMED', '2026-09-05'), ('legacy-unsubscribed', 'UNSUBSCRIBED', '2026-09-05')`);
      for (const statement of sql.split(";").filter((part) => part.trim())) await tx.$executeRawUnsafe(statement);
      const rows = await tx.$queryRaw<Array<{ status: string; requestedAt: Date; requestId: string | null; requestSource: string | null; requestExpiresAt: Date | null }>>`SELECT * FROM "Subscriber" ORDER BY "id"`;
      expect(rows.map(({ status, requestedAt, requestId, requestSource, requestExpiresAt }) => ({ status, requestedAt, requestId, requestSource, requestExpiresAt }))).toEqual([
        { status: "CONFIRMED", requestedAt: new Date("2026-09-05T00:00:00Z"), requestId: null, requestSource: null, requestExpiresAt: null },
        { status: "PENDING", requestedAt: new Date("2026-09-05T00:00:00Z"), requestId: null, requestSource: null, requestExpiresAt: null },
        { status: "UNSUBSCRIBED", requestedAt: new Date("2026-09-05T00:00:00Z"), requestId: null, requestSource: null, requestExpiresAt: null },
      ]);
    });
  });

  it("provisions configure additively for existing ADMIN roles without changing other grants", async () => {
    const sql = readFileSync("prisma/migrations/20260905022000_provision_newsletter_configure_permission/migration.sql", "utf8");
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "Permission" ("key" TEXT PRIMARY KEY, "name" TEXT) ON COMMIT DROP');
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "Role" ("id" TEXT, "key" TEXT) ON COMMIT DROP');
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "RolePermission" ("id" TEXT, "roleId" TEXT, "permissionKey" TEXT) ON COMMIT DROP');
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "PermissionVersion" ("id" TEXT, "value" INTEGER, "updatedAt" TIMESTAMP) ON COMMIT DROP');
      await tx.$executeRawUnsafe(`INSERT INTO "Role" VALUES ('admin', 'ADMIN'), ('editor', 'EDITOR')`);
      await tx.$executeRawUnsafe(`INSERT INTO "RolePermission" VALUES ('existing', 'editor', 'posts:write')`);
      await tx.$executeRawUnsafe(`INSERT INTO "PermissionVersion" VALUES ('global', 0, CURRENT_TIMESTAMP)`);
      for (let replay = 0; replay < 2; replay++) {
        for (const statement of sql.split(";").filter((part) => part.trim())) await tx.$executeRawUnsafe(statement);
      }
      expect(await tx.$queryRaw`SELECT "roleId", "permissionKey" FROM "RolePermission" ORDER BY "roleId"`).toEqual([
        { roleId: "admin", permissionKey: "subscribers:configure" }, { roleId: "editor", permissionKey: "posts:write" },
      ]);
    });
  });
});
