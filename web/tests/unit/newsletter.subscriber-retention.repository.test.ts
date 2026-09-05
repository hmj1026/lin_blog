import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryRaw } = vi.hoisted(() => ({ queryRaw: vi.fn() }));

vi.mock("@/lib/db", () => ({
  prisma: { $queryRaw: queryRaw },
}));

import { subscriberRetentionRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/subscriber-retention.repository.prisma";

describe("subscriberRetentionRepositoryPrisma", () => {
  beforeEach(() => vi.clearAllMocks());

  it("purges only bounded pending rows older than the request cutoff", async () => {
    queryRaw.mockResolvedValue([{ id: "one" }, { id: "two" }]);
    const requestedBefore = new Date("2026-08-06T00:00:00.000Z");

    await expect(
      subscriberRetentionRepositoryPrisma.purgeExpiredPending({ requestedBefore, take: 100 })
    ).resolves.toBe(2);

    const sql = (queryRaw.mock.calls[0][0] as readonly string[]).join("?");
    expect(sql).toContain('"status" = \'PENDING\'');
    expect(sql).toContain('"requestedAt" <');
    expect(sql).toContain("LIMIT");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).not.toMatch(/SELECT[^;]*(?:"email"|"name")/i);
  });

  it("clears only expired credential fields in a bounded batch", async () => {
    queryRaw.mockResolvedValue([{ id: "one" }]);
    const expiredBefore = new Date("2026-09-05T00:00:00.000Z");

    await expect(
      subscriberRetentionRepositoryPrisma.clearExpiredCredentials({ expiredBefore, take: 50 })
    ).resolves.toBe(1);

    const sql = (queryRaw.mock.calls[0][0] as readonly string[]).join("?");
    expect(sql).toContain('"confirmationExpiresAt" <');
    expect(sql).toContain('"managementExpiresAt" <');
    expect(sql).toContain('"confirmationTokenHash" = CASE');
    expect(sql).toContain('"managementTokenHash" = CASE');
    expect(sql).toContain("LIMIT");
    expect(sql).not.toMatch(/SELECT[^;]*(?:"email"|"name")/i);
  });

  it("propagates cleanup failures instead of silently reporting zero", async () => {
    queryRaw.mockRejectedValue(new Error("cleanup failed"));

    await expect(
      subscriberRetentionRepositoryPrisma.purgeExpiredPending({
        requestedBefore: new Date(),
        take: 10,
      })
    ).rejects.toThrow("cleanup failed");
  });
});
