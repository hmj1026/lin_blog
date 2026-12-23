import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

/** 移除 PostgreSQL 對大小寫敏感識別字才保留的引號，讓索引斷言不依賴輸出格式。 */
function normalizeIndexDefinition(definition: string): string {
  return definition.replaceAll('"', "");
}

/** 訂閱關係在 PostgreSQL 的結構與限制。 */
describe("訂閱關係資料表契約", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => truncateAll(prisma));

  it("declares lifecycle, consent, and purpose-separated credential columns", async () => {
    const rows = await prisma.$queryRawUnsafe<
      Array<{
        column_name: string;
        data_type: string;
        udt_name: string;
        is_nullable: "YES" | "NO";
        column_default: string | null;
      }>
    >(
      `SELECT column_name, data_type, udt_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'Subscriber'
       ORDER BY column_name`
    );
    const byName = Object.fromEntries(rows.map((row) => [row.column_name, row]));

    for (const required of [
      "id",
      "email",
      "status",
      "requestedAt",
      "consentNoticeVersion",
      "createdAt",
      "updatedAt",
    ]) {
      expect(byName[required]?.is_nullable).toBe("NO");
    }
    for (const nullable of [
      "name",
      "confirmedAt",
      "lastUnsubscribedAt",
      "confirmationTokenHash",
      "confirmationNonce",
      "confirmationIssuedAt",
      "confirmationExpiresAt",
      "confirmationDeliveryRequestedAt",
      "managementTokenHash",
      "managementNonce",
      "managementIssuedAt",
      "managementExpiresAt",
      "managementDeliveryRequestedAt",
    ]) {
      expect(byName[nullable]?.is_nullable).toBe("YES");
    }
    // 只存雜湊；不得有存放明文 token 的欄位
    expect(rows.map((row) => row.column_name).filter((name) => /token$/i.test(name))).toEqual([]);
    expect(byName.status).toMatchObject({
      data_type: "USER-DEFINED",
      udt_name: "SubscriberStatus",
    });
    expect(byName.status.column_default).toContain("PENDING");
    expect(byName.consentNoticeVersion.column_default).toContain("2026-09-05-v1");
  });

  it("has id primary key and unique indexes for Email and both credential hashes", async () => {
    const primary = await prisma.$queryRawUnsafe<Array<{ column_name: string }>>(
      `SELECT kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.table_schema = 'public'
         AND tc.table_name = 'Subscriber'
         AND tc.constraint_type = 'PRIMARY KEY'`
    );
    expect(primary.map((row) => row.column_name)).toEqual(["id"]);

    const indexes = await prisma.$queryRawUnsafe<Array<{ indexdef: string }>>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = 'Subscriber'`
    );
    const uniqueDefinitions = indexes
      .map((row) => normalizeIndexDefinition(row.indexdef))
      .filter((definition) => /CREATE UNIQUE INDEX/i.test(definition));
    for (const column of ["email", "confirmationTokenHash", "managementTokenHash"]) {
      expect(uniqueDefinitions.some((definition) => definition.includes(`(${column})`))).toBe(true);
    }
  });

  it("has bounded lifecycle and credential retention indexes", async () => {
    const indexes = await prisma.$queryRawUnsafe<Array<{ indexdef: string }>>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = 'Subscriber'`
    );
    const definitions = indexes
      .map((row) => normalizeIndexDefinition(row.indexdef))
      .join("\n");

    expect(definitions).toMatch(/status.*requestedAt/);
    expect(definitions).toMatch(/status.*confirmedAt/);
    expect(definitions).toContain("confirmationExpiresAt");
    expect(definitions).toContain("managementExpiresAt");
  });

  it("accepts an Email-only pending row and rejects a duplicate normalized Email", async () => {
    await prisma.newsletterSubscription.create({ data: { email: "dup@example.com" } });

    await expect(
      prisma.newsletterSubscription.create({ data: { email: "dup@example.com" } })
    ).rejects.toThrow();
    await expect(
      prisma.newsletterSubscription.findUnique({ where: { email: "dup@example.com" } })
    ).resolves.toMatchObject({ name: null, status: "PENDING" });
  });
});
