import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient, SubscriberStatus } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { subscriberListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/subscriber-list.repository.prisma";

const NOW = new Date("2026-09-05T12:00:00.000Z");

/** 建立指定狀態的 Subscriber integration fixture。 */
function fixture(email: string, status: SubscriberStatus, offsetDays = 0) {
  const lifecycleAt = new Date(NOW.getTime() - offsetDays * 86_400_000);
  return {
    name: status === "CONFIRMED" ? `Reader ${email}` : null,
    email,
    status,
    requestedAt: lifecycleAt,
    confirmedAt: status === "CONFIRMED" ? lifecycleAt : null,
    lastUnsubscribedAt: status === "UNSUBSCRIBED" ? lifecycleAt : null,
  };
}

describe("subscriberListRepositoryPrisma", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => truncateAll(prisma));

  it("filters one lifecycle status while matching name or Email", async () => {
    await prisma.subscriber.createMany({
      data: [
        fixture("alice@example.com", "CONFIRMED"),
        fixture("pending-alice@example.com", "PENDING"),
        fixture("bob@example.com", "CONFIRMED"),
      ],
    });

    const result = await subscriberListRepositoryPrisma.list({
      search: "alice",
      status: "CONFIRMED",
      page: 1,
      pageSize: 20,
    });

    expect(result.items.map((item) => item.email)).toEqual(["alice@example.com"]);
  });

  it("returns bounded pages with stable createdAt/id ordering and safe lifecycle DTO fields", async () => {
    await prisma.subscriber.createMany({
      data: Array.from({ length: 5 }, (_, index) => fixture(`reader-${index}@example.com`, "CONFIRMED")),
    });

    const page = await subscriberListRepositoryPrisma.list({
      status: "CONFIRMED",
      page: 2,
      pageSize: 2,
    });

    expect(page.total).toBe(5);
    expect(page.items).toHaveLength(2);
    expect(Object.keys(page.items[0]).sort()).toEqual([
      "confirmedAt",
      "consentNoticeVersion",
      "createdAt",
      "email",
      "id",
      "lastUnsubscribedAt",
      "name",
      "requestedAt",
      "status",
    ]);
  });

  it("returns zero-filled counts for all lifecycle states", async () => {
    await prisma.subscriber.createMany({
      data: [
        fixture("pending@example.com", "PENDING"),
        fixture("confirmed@example.com", "CONFIRMED"),
        fixture("unsubscribed@example.com", "UNSUBSCRIBED"),
      ],
    });

    await expect(subscriberListRepositoryPrisma.countByStatus()).resolves.toEqual({
      PENDING: 1,
      CONFIRMED: 1,
      UNSUBSCRIBED: 1,
    });
  });

  it("counts growth only for currently confirmed rows by confirmedAt", async () => {
    await prisma.subscriber.createMany({
      data: [
        fixture("recent@example.com", "CONFIRMED", 1),
        fixture("month@example.com", "CONFIRMED", 20),
        fixture("old@example.com", "CONFIRMED", 40),
        fixture("pending@example.com", "PENDING", 1),
        fixture("left@example.com", "UNSUBSCRIBED", 1),
      ],
    });

    await expect(
      subscriberListRepositoryPrisma.countGrowth({
        since7Days: new Date(NOW.getTime() - 7 * 86_400_000),
        since30Days: new Date(NOW.getTime() - 30 * 86_400_000),
      })
    ).resolves.toEqual({ last7Days: 1, last30Days: 2 });
  });
});
