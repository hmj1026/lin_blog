import { beforeEach, describe, expect, it, vi } from "vitest";

const { executeRaw, queryRaw } = vi.hoisted(() => ({ executeRaw: vi.fn(), queryRaw: vi.fn() }));

vi.mock("@/lib/db", () => ({
  prisma: { $queryRaw: queryRaw, $transaction: async (work: (tx: { $executeRaw: typeof executeRaw; $queryRaw: typeof queryRaw }) => Promise<unknown>) => work({ $executeRaw: executeRaw, $queryRaw: queryRaw }) },
}));

vi.mock("@/modules/newsletter/infrastructure/prisma/delivery-locks", () => ({ lockState: vi.fn(async () => ({})) }));

import { lockState } from "@/modules/newsletter/infrastructure/prisma/delivery-locks";
import { newsletterSubscriptionRetentionRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-retention.repository.prisma";

describe("newsletterSubscriptionRetentionRepositoryPrisma", () => {
  beforeEach(() => vi.clearAllMocks());

  it("purges only bounded pending rows older than the request cutoff", async () => {
    queryRaw.mockResolvedValue([{ id: "one" }, { id: "two" }]);
    const now = new Date("2026-08-06T00:00:00.000Z");

    await expect(
      newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now, take: 100 })
    ).resolves.toBe(2);

    expect(lockState).toHaveBeenCalledOnce();
    const repairSql = (executeRaw.mock.calls[0][0] as readonly string[]).join("?");
    expect(repairSql).toContain('MIN(job."firstAttemptAt")');
    expect(repairSql).toContain('job."status" = \'UNKNOWN\'');
    expect(repairSql).toContain('job."uncertain" = true');
    expect(repairSql).toContain('subscriber."requestFirstAcceptedAt" IS NULL');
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
      newsletterSubscriptionRetentionRepositoryPrisma.clearExpiredCredentials({ expiredBefore, take: 50 })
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
      newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({
        now: new Date(),
        take: 10,
      })
    ).rejects.toThrow("cleanup failed");
  });
});
