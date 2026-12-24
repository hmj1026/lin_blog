import { describe, expect, it, vi } from "vitest";
import { newsletterSubscriptionExportRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-list.repository.prisma";
import { prisma } from "@/lib/db";

vi.mock("@/lib/db", () => ({ prisma: { newsletterSubscription: { findMany: vi.fn(async () => []) } } }));

describe("匯出的游標條件", () => {
  it("最外層以 createdAt 上界限制範圍，讓查詢能用索引定位", async () => {
    const createdAt = new Date("2026-09-01T00:00:00Z");

    await newsletterSubscriptionExportRepositoryPrisma.listBatch(
      { status: "CONFIRMED" },
      { id: "s2", createdAt } as never,
      500,
    );

    expect(vi.mocked(prisma.newsletterSubscription.findMany).mock.calls[0][0]?.where).toEqual({
      AND: [
        { status: "CONFIRMED" },
        { createdAt: { lte: createdAt } },
        { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: "s2" } }] },
      ],
    });
  });
});
