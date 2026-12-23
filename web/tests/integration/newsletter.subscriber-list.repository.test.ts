import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient, NewsletterSubscriptionStatus } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { isSubscriberDeliverable, NEWSLETTER_CONSENT_NOTICE_VERSION } from "@/modules/newsletter/domain";
import { newsletterSubscriptionListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-list.repository.prisma";

const NOW = new Date("2026-09-05T12:00:00.000Z");

/** 建立指定狀態的 Subscriber integration fixture。 */
function fixture(
  email: string,
  status: NewsletterSubscriptionStatus,
  offsetDays = 0,
  consentNoticeVersion = NEWSLETTER_CONSENT_NOTICE_VERSION
) {
  const lifecycleAt = new Date(NOW.getTime() - offsetDays * 86_400_000);
  return {
    name: status === "CONFIRMED" ? `Reader ${email}` : null,
    email,
    status,
    requestedAt: lifecycleAt,
    confirmedAt: status === "CONFIRMED" ? lifecycleAt : null,
    lastUnsubscribedAt: status === "UNSUBSCRIBED" ? lifecycleAt : null,
    consentNoticeVersion,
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
    await prisma.newsletterSubscription.createMany({
      data: [
        fixture("alice@example.com", "CONFIRMED"),
        fixture("pending-alice@example.com", "PENDING"),
        fixture("bob@example.com", "CONFIRMED"),
      ],
    });

    const result = await newsletterSubscriptionListRepositoryPrisma.list({
      search: "alice",
      status: "CONFIRMED",
      page: 1,
      pageSize: 20,
    });

    expect(result.items.map((item) => item.email)).toEqual(["alice@example.com"]);
  });

  it("returns bounded pages with stable createdAt/id ordering and safe lifecycle DTO fields", async () => {
    await prisma.newsletterSubscription.createMany({
      data: Array.from({ length: 5 }, (_, index) => fixture(`reader-${index}@example.com`, "CONFIRMED")),
    });

    const page = await newsletterSubscriptionListRepositoryPrisma.list({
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
    await prisma.newsletterSubscription.createMany({
      data: [
        fixture("pending@example.com", "PENDING"),
        fixture("confirmed@example.com", "CONFIRMED"),
        fixture("unsubscribed@example.com", "UNSUBSCRIBED"),
      ],
    });

    await expect(newsletterSubscriptionListRepositoryPrisma.countByStatus()).resolves.toEqual({
      PENDING: 1,
      CONFIRMED: 1,
      UNSUBSCRIBED: 1,
    });
  });

  it("僅計算位於含端點 UTC 成長區間的現行可寄送確認訂閱者", async () => {
    const since7Days = new Date(NOW.getTime() - 7 * 86_400_000);
    const since30Days = new Date(NOW.getTime() - 30 * 86_400_000);
    const fixtures = [
      fixture("seven-day-boundary@example.com", "CONFIRMED", 7),
      fixture("thirty-day-boundary@example.com", "CONFIRMED", 30),
      fixture("outdated@example.com", "CONFIRMED", 1, "2026-01-01-v1"),
      { ...fixture("missing-confirmation@example.com", "CONFIRMED", 1), confirmedAt: null },
      fixture("pending@example.com", "PENDING", 1),
      fixture("unsubscribed@example.com", "UNSUBSCRIBED", 1),
      fixture("outside-window@example.com", "CONFIRMED", 31),
    ];
    await prisma.newsletterSubscription.createMany({ data: fixtures });

    const growth = await newsletterSubscriptionListRepositoryPrisma.countGrowth({
      since7Days,
      since30Days,
      currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
    });

    expect(growth).toEqual({ last7Days: 1, last30Days: 2 });
    const deliverableConfirmations = fixtures.filter((item) => item.confirmedAt && isSubscriberDeliverable(item));
    expect(deliverableConfirmations.filter((item) => item.confirmedAt! >= since7Days)).toHaveLength(growth.last7Days);
    expect(deliverableConfirmations.filter((item) => item.confirmedAt! >= since30Days)).toHaveLength(growth.last30Days);
  });
});
