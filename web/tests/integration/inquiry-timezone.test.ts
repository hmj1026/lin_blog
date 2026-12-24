import { afterAll, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

// 只用一條連線，SET TIME ZONE 才會套用到之後的每個查詢；須在載入 @/lib/db 前設定
const url = new URL(resolveTestDatabaseUrl());
url.searchParams.set("connection_limit", "1");
process.env.DATABASE_URL = url.toString();

const { prisma: app } = await import("@/lib/db");
const { inquiryRepositoryPrisma: repo } = await import("@/modules/inquiries/infrastructure/prisma/inquiry.repository.prisma");
const prisma = createTestPrismaClient();

describe("連線時區不是 UTC 時的通知時間（資料庫）", () => {
  afterAll(async () => {
    await app.$disconnect();
    await prisma.$disconnect();
  });

  it("存值仍為 UTC，冷卻以實際經過時間判斷", async () => {
    await truncateAll(prisma);
    const { id: typeId } = await prisma.inquiryType.create({ data: { slug: "project", name: "接案合作" } });
    const { id } = await prisma.contactInquiry.create({
      data: {
        typeId, typeName: "接案合作", submissionId: "timezone", name: "n", email: "a@b.test",
        message: "m", consentVersion: "v", expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await app.$executeRawUnsafe("SET TIME ZONE 'Asia/Taipei'");
    expect((await app.$queryRawUnsafe<Array<{ TimeZone: string }>>("SHOW TIME ZONE"))[0].TimeZone).toBe("Asia/Taipei");
    const first = new Date("2026-12-25T01:00:00.000Z");
    const after = (seconds: number) => new Date(first.getTime() + seconds * 1000);
    const claim = (seconds: number) => repo.claimNotification(id, after(seconds), after(seconds - 60));

    expect(await repo.claimNotification(id, first, null)).toBe(true);

    expect((await prisma.contactInquiry.findUniqueOrThrow({ where: { id } })).notifyAttemptedAt).toEqual(first);
    expect(await claim(30)).toBe(false);
    expect(await claim(61)).toBe(true);
    expect((await prisma.contactInquiry.findUniqueOrThrow({ where: { id } })).notifyAttemptedAt).toEqual(after(61));
  });
});
