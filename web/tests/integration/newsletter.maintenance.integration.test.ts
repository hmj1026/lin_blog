import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { createMaintenanceOrchestrator } from "@/modules/maintenance/application/orchestrator";
import { newsletterSubscriptionRetentionRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-retention.repository.prisma";

import { newsletterIntegrationStack } from "./helpers/newsletter";
import { createNewsletterCredentialService } from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";
import { toNewsletterSubscriptionPersistenceData, toNewsletterSubscriptionRecord } from "@/modules/newsletter/infrastructure/prisma/mappers";

const NOW = new Date("2026-09-05T12:00:00.000Z");

describe("Newsletter maintenance integration", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => truncateAll(prisma));

  it("keeps held legacy requests until delivery starts, then allows one 30-day window", async () => {
    const day = 86_400_000;
    const repo = newsletterSubscriptionRetentionRepositoryPrisma;
    await prisma.newsletterSubscription.create({ data: { id: "held", email: "held@example.test", requestedAt: new Date("2025-01-01T00:00:00Z"), retentionHeld: true } });
    expect(await repo.purgeExpiredPending({ now: NOW, take: 50 })).toBe(0);

    expect(await repo.startHeldRetention(NOW)).toBe(1);
    expect(await repo.startHeldRetention(new Date(NOW.getTime() + 10 * day))).toBe(0);
    expect(await repo.purgeExpiredPending({ now: new Date(NOW.getTime() + 30 * day - 1), take: 50 })).toBe(0);
    expect(await repo.purgeExpiredPending({ now: new Date(NOW.getTime() + 30 * day), take: 50 })).toBe(1);
  });

  it.each([[true, "DEFERRED", 180], [false, "ONLINE", 30]] as const)("opens a new round when a held reader applies again (deferred %s)", async (deferred, source, days) => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: !deferred } });
    await prisma.newsletterSubscription.create({ data: { id: "held", email: "held@example.test", requestedAt: new Date("2025-01-01T00:00:00Z"), retentionHeld: true } });
    await newsletterIntegrationStack({ deferred, now: NOW }).useCases.subscribe({ email: "held@example.test", sourceKey: "source", captchaToken: "ok" });
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "held" } })).toMatchObject({
      status: "PENDING", retentionHeld: false, requestSource: source, requestedAt: NOW, requestExpiresAt: new Date(NOW.getTime() + days * 86_400_000),
    });
    expect(await prisma.newsletterDeliveryJob.count()).toBe(deferred ? 0 : 1);
  });

  it("limits each cleanup to the requested batch and leaves the rest for the next run", async () => {
    const repo = newsletterSubscriptionRetentionRepositoryPrisma;
    const expired = new Date("2026-01-01T00:00:00Z");
    await prisma.newsletterSubscription.createMany({ data: [1, 2, 3].flatMap((index) => [
      { id: `pending-${index}`, email: `pending-${index}@example.test`, requestedAt: expired },
      { id: `confirmed-${index}`, email: `confirmed-${index}@example.test`, status: "CONFIRMED" as const,
        managementTokenHash: `hash-${index}`, managementNonce: "nonce", managementIssuedAt: expired, managementExpiresAt: expired, managementDeliveryRequestedAt: expired },
    ]) });

    expect([await repo.purgeExpiredPending({ now: NOW, take: 2 }), await repo.purgeExpiredPending({ now: NOW, take: 2 })]).toEqual([2, 1]);
    expect([await repo.clearExpiredCredentials({ expiredBefore: NOW, take: 2 }), await repo.clearExpiredCredentials({ expiredBefore: NOW, take: 2 })]).toEqual([2, 1]);
  });

  it("skips rows locked by another transaction instead of waiting for them", async () => {
    const repo = newsletterSubscriptionRetentionRepositoryPrisma;
    const expired = new Date("2026-01-01T00:00:00Z");
    await prisma.newsletterSubscription.createMany({ data: ["locked", "free"].map((id) => ({
      id, email: `${id}@example.test`, requestedAt: expired,
      confirmationTokenHash: `hash-${id}`, confirmationNonce: "nonce", confirmationIssuedAt: expired, confirmationExpiresAt: expired, confirmationDeliveryRequestedAt: expired,
    })) });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = 'locked' FOR UPDATE`;
      expect(await repo.clearExpiredCredentials({ expiredBefore: NOW, take: 50 })).toBe(1);
      expect(await repo.purgeExpiredPending({ now: NOW, take: 50 })).toBe(1);
    });
    expect(await prisma.newsletterSubscription.findMany({ select: { id: true } })).toEqual([{ id: "locked" }]);
  });

  it("purges at first acceptance plus 30 days even when the stored original deadline is later", async () => {
    await prisma.newsletterSubscription.create({ data: {
      id: "accepted", email: "accepted@example.test", requestedAt: new Date("2026-03-09T12:00:00Z"),
      requestId: "accepted-round", requestSource: "DEFERRED", requestNoticeVersion: "2026-09-05-deferred-v1",
      requestRetentionDays: 365, requestExpiresAt: new Date("2027-03-09T12:00:00Z"),
      requestFirstAcceptedAt: new Date("2026-08-06T12:00:00Z"),
    } });
    expect(await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: new Date(NOW.getTime() - 1), take: 50 })).toBe(0);
    expect(await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: NOW, take: 50 })).toBe(1);
  });

  it("repairs a missing UNKNOWN anchor from the earliest saved attempt before enforcing its 30-day deadline", async () => {
    const earliestAttempt = new Date("2026-08-06T12:00:00.000Z");
    await prisma.newsletterSubscription.create({ data: {
      id: "unknown", email: "unknown@example.test", requestedAt: new Date("2026-03-09T12:00:00Z"),
      requestId: "unknown-round", requestSource: "DEFERRED", requestNoticeVersion: "2026-09-05-deferred-v1",
      requestRetentionDays: 365, requestExpiresAt: new Date("2027-03-09T12:00:00Z"),
    } });
    await prisma.newsletterDeliveryJob.createMany({ data: [
      { id: "unknown-earliest", subscriptionId: "unknown", requestId: "unknown-round", purpose: "confirmation", idempotencyKey: "unknown-earliest", status: "UNKNOWN", uncertain: true, firstAttemptAt: earliestAttempt },
      { id: "unknown-later", subscriptionId: "unknown", requestId: "unknown-round", purpose: "confirmation", idempotencyKey: "unknown-later", status: "UNKNOWN", uncertain: true, firstAttemptAt: new Date("2026-08-07T12:00:00.000Z") },
    ] });

    expect(await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: new Date(NOW.getTime() - 1), take: 50 })).toBe(0);
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "unknown" } })).toMatchObject({
      requestFirstAcceptedAt: earliestAttempt,
      requestExpiresAt: NOW,
    });
    expect(await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: NOW, take: 50 })).toBe(1);
  });

  it("does not repair an UNKNOWN status that lacks uncertainty evidence", async () => {
    const originalDeadline = new Date("2027-03-09T12:00:00.000Z");
    await prisma.newsletterSubscription.create({ data: {
      id: "known-rejection", email: "known-rejection@example.test", requestedAt: new Date("2026-03-09T12:00:00Z"),
      requestId: "known-rejection-round", requestSource: "DEFERRED", requestNoticeVersion: "2026-09-05-deferred-v1",
      requestRetentionDays: 365, requestExpiresAt: originalDeadline,
    } });
    await prisma.newsletterDeliveryJob.create({ data: {
      id: "payload-changed", subscriptionId: "known-rejection", requestId: "known-rejection-round", purpose: "confirmation",
      idempotencyKey: "payload-changed", status: "UNKNOWN", uncertain: false, errorCode: "PAYLOAD_CHANGED",
      firstAttemptAt: new Date(NOW.getTime() - 30 * 86_400_000),
    } });

    expect(await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: NOW, take: 50 })).toBe(0);
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "known-rejection" } })).toMatchObject({
      requestFirstAcceptedAt: null,
      requestExpiresAt: originalDeadline,
    });
  });

  it("retains deferred requests past 30 days and purges them exactly at their promised deadline", async () => {
    await prisma.newsletterSubscription.create({ data: {
      id: "deferred", email: "deferred@example.test", requestedAt: new Date("2026-03-09T12:00:00Z"),
      requestId: "round-one", requestSource: "DEFERRED", requestNoticeVersion: "2026-09-05-deferred-v1",
      requestRetentionDays: 180, requestExpiresAt: NOW,
    } });
    const runAt = (now: Date) => createMaintenanceOrchestrator({
      purgeNewsletterDeliveryMetadata: async () => 0, purgeNewsletterPreviews: async () => 0, dispatchNewsletter: async () => ({ accepted: 0 }),
      publishScheduledPosts: async () => ({ count: 0, published: [] }), purgeExpiredAuditEvents: async () => 0,
      purgeExpiredPending: newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending,
      clearExpiredCredentials: newsletterSubscriptionRetentionRepositoryPrisma.clearExpiredCredentials,
      now: () => now, warn: vi.fn(),
    }).run();
    expect((await runAt(new Date("2026-09-05T11:59:59.999Z"))).counts.pendingPurged).toBe(0);
    expect((await runAt(NOW)).counts.pendingPurged).toBe(1);
  });

  it("purges only old pending rows, clears expired credentials, and keeps scheduled publishing independent", async () => {
    await prisma.newsletterSubscription.createMany({
      data: [
        {
          id: "old-pending",
          email: "old-pending@example.test",
          status: "PENDING",
          requestedAt: new Date("2026-08-05T11:59:59.000Z"),
        },
        {
          id: "recent-pending",
          email: "recent-pending@example.test",
          status: "PENDING",
          requestedAt: new Date("2026-08-07T12:00:00.000Z"),
        },
        {
          id: "confirmed-expired-credential",
          email: "confirmed@example.test",
          status: "CONFIRMED",
          confirmedAt: NOW,
          confirmationTokenHash: "expired-confirmation-hash",
          confirmationNonce: "expired-confirmation-nonce",
          confirmationIssuedAt: new Date("2026-09-03T12:00:00.000Z"),
          confirmationExpiresAt: new Date("2026-09-04T12:00:00.000Z"),
          confirmationDeliveryRequestedAt: new Date("2026-09-03T12:00:00.000Z"),
        },
      ],
    });

    const publishScheduledPosts = vi.fn(async () => ({ count: 1, published: [] }));
    const orchestrator = createMaintenanceOrchestrator({
      purgeNewsletterDeliveryMetadata: async () => 0, purgeNewsletterPreviews: async () => 0, dispatchNewsletter: async () => ({ accepted: 0 }),
      publishScheduledPosts,
      purgeExpiredAuditEvents: async () => 0,
      purgeExpiredPending: (params) =>
        newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending(params),
      clearExpiredCredentials: (params) =>
        newsletterSubscriptionRetentionRepositoryPrisma.clearExpiredCredentials(params),
      now: () => NOW,
      warn: vi.fn(),
    });

    await expect(orchestrator.run()).resolves.toEqual({
      published: [],
      counts: { published: 1, auditPurged: 0, pendingPurged: 1, credentialsCleared: 1, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      failedJobs: [],
    });
    expect(publishScheduledPosts).toHaveBeenCalledWith(NOW);
    await expect(prisma.newsletterSubscription.findUnique({ where: { id: "old-pending" } })).resolves.toBeNull();
    await expect(prisma.newsletterSubscription.findUnique({ where: { id: "recent-pending" } })).resolves.not.toBeNull();
    await expect(
      prisma.newsletterSubscription.findUnique({ where: { id: "confirmed-expired-credential" } })
    ).resolves.toMatchObject({
      status: "CONFIRMED",
      confirmationTokenHash: null,
      confirmationNonce: null,
      confirmationExpiresAt: null,
    });
  });

  it("does not block scheduled publishing when a retention job fails", async () => {
    const publishScheduledPosts = vi.fn(async () => ({ count: 2, published: [] }));
    const orchestrator = createMaintenanceOrchestrator({
      purgeNewsletterDeliveryMetadata: async () => 0, purgeNewsletterPreviews: async () => 0, dispatchNewsletter: async () => ({ accepted: 0 }),
      publishScheduledPosts,
      purgeExpiredAuditEvents: async () => 0,
      purgeExpiredPending: async () => {
        throw new Error("database unavailable");
      },
      clearExpiredCredentials: async () => 0,
      now: () => NOW,
      warn: vi.fn(),
    });

    const result = await orchestrator.run();

    expect(result.counts.published).toBe(2);
    expect(result.failedJobs).toEqual(["newsletter-pending-retention"]);
  });
  it.each(["confirmation", "management"] as const)("keeps %s delivery suppressed across expired credential cleanup", async (purpose) => {
    let now = new Date(NOW.getTime() - (purpose === "confirmation" ? 24 * 60 : 30) * 60_000);
    const service = createNewsletterCredentialService({ secret: "test-secret-with-at-least-32-characters", now: () => now });
    const issued = service.issue({ purpose, subscriptionId: "cooldown-reader" });
    now = new Date(NOW.getTime() - 60_000);
    const resent = service.prepareDelivery({ purpose, subscriptionId: "cooldown-reader", existing: issued.credential });
    if (resent.action === "suppressed") throw new Error("Expected eligible resend");
    const credentialKey = purpose === "confirmation" ? "confirmationCredential" : "managementCredential";
    await prisma.newsletterSubscription.create({ data: {
      id: "cooldown-reader",
      ...toNewsletterSubscriptionPersistenceData({
        id: "cooldown-reader", email: "cooldown@example.test", name: null,
        status: purpose === "confirmation" ? "PENDING" : "CONFIRMED",
        createdAt: NOW, requestedAt: NOW, confirmedAt: null, lastUnsubscribedAt: null,
        consentNoticeVersion: "2026-09-05", confirmationCredential: null, managementCredential: null,
        [credentialKey]: resent.credential,
      }),
    } });
    now = new Date(NOW.getTime() + 60_000);
    await newsletterSubscriptionRetentionRepositoryPrisma.clearExpiredCredentials({ expiredBefore: now, take: 50 });
    const row = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { id: "cooldown-reader" } });
    expect(service.prepareDelivery({ purpose, subscriptionId: row.id, existing: toNewsletterSubscriptionRecord(row)[credentialKey] })).toEqual({ action: "suppressed" });

    now = new Date(NOW.getTime() + 9 * 60_000);
    await newsletterSubscriptionRetentionRepositoryPrisma.clearExpiredCredentials({ expiredBefore: now, take: 50 });
    const cleared = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { id: "cooldown-reader" } });
    expect(toNewsletterSubscriptionRecord(cleared)[credentialKey]).toBeNull();
  });

});
