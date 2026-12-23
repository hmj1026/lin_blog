import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { NEWSLETTER_CONSENT_NOTICE_VERSION } from "@/modules/newsletter/domain";

vi.mock("@/lib/db", () => ({
  prisma: {
    newsletterSubscription: {
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
  },
}));

import { newsletterSubscriptionListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-list.repository.prisma";

const REQUESTED_AT = new Date("2026-09-01T00:00:00.000Z");
const CONFIRMED_AT = new Date("2026-09-02T00:00:00.000Z");

/** 建立後台安全名單 query 的 Prisma-like row。 */
function listRow() {
  return {
    id: "subscription-1",
    name: "讀者",
    email: "reader@example.com",
    status: "CONFIRMED",
    consentNoticeVersion: "2026-09-05-v1",
    createdAt: REQUESTED_AT,
    requestedAt: REQUESTED_AT,
    confirmedAt: CONFIRMED_AT,
    lastUnsubscribedAt: null,
  };
}

describe("newsletterSubscriptionListRepositoryPrisma", () => {
  beforeEach(() => vi.clearAllMocks());

  it("filters one lifecycle status with bounded search and returns only the safe DTO", async () => {
    (prisma.newsletterSubscription.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([listRow()]);
    (prisma.newsletterSubscription.count as ReturnType<typeof vi.fn>).mockResolvedValue(1);

    const result = await newsletterSubscriptionListRepositoryPrisma.list({
      search: "reader",
      status: "CONFIRMED",
      page: 2,
      pageSize: 20,
    });

    expect(result).toEqual({ items: [listRow()], total: 1 });
    expect(prisma.newsletterSubscription.findMany).toHaveBeenCalledWith({
      where: {
        status: "CONFIRMED",
        OR: [
          { name: { contains: "reader", mode: "insensitive" } },
          { email: { contains: "reader", mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        consentNoticeVersion: true,
        createdAt: true,
        requestedAt: true,
        confirmedAt: true,
        lastUnsubscribedAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: 20,
      take: 20,
    });
    expect(Object.keys(result.items[0]).sort()).toEqual(Object.keys(listRow()).sort());
  });

  it("fills missing lifecycle groups with zero", async () => {
    (prisma.newsletterSubscription.groupBy as ReturnType<typeof vi.fn>).mockResolvedValue([
      { status: "PENDING", _count: { _all: 4 } },
      { status: "CONFIRMED", _count: { _all: 7 } },
    ]);

    await expect(newsletterSubscriptionListRepositoryPrisma.countByStatus()).resolves.toEqual({
      PENDING: 4,
      CONFIRMED: 7,
      UNSUBSCRIBED: 0,
    });
  });

  it("counts growth only from currently confirmed rows and confirmedAt", async () => {
    (prisma.newsletterSubscription.count as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5);
    const since7Days = new Date("2026-08-29T00:00:00.000Z");
    const since30Days = new Date("2026-08-06T00:00:00.000Z");

    await expect(
      newsletterSubscriptionListRepositoryPrisma.countGrowth({
        since7Days,
        since30Days,
        currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
      })
    ).resolves.toEqual({ last7Days: 2, last30Days: 5 });

    expect(prisma.newsletterSubscription.count).toHaveBeenNthCalledWith(1, {
      where: {
        status: "CONFIRMED",
        confirmedAt: { gte: since7Days },
        consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
      },
    });
    expect(prisma.newsletterSubscription.count).toHaveBeenNthCalledWith(2, {
      where: {
        status: "CONFIRMED",
        confirmedAt: { gte: since30Days },
        consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
      },
    });
  });

  it("propagates aggregate query failures", async () => {
    (prisma.newsletterSubscription.groupBy as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("query failed"));

    await expect(newsletterSubscriptionListRepositoryPrisma.countByStatus()).rejects.toThrow("query failed");
  });
});
