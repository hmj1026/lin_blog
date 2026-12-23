import { newsletterIntegrationStack } from "./helpers/newsletter";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { createNewsletterBackfillPreview } from "@/modules/newsletter/application/backfill-preview";
import { newsletterBackfillRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/backfill.repository.prisma";
import { createNewsletterAdministration } from "@/modules/newsletter/application/administration";
import { newsletterDeliveryRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma";
import { DEFERRED_NOTICE_VERSION } from "@/modules/newsletter/domain/request-policy";

const NOW = new Date("2026-09-05T12:00:00Z");

describe("Deferred confirmation preview", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => truncateAll(prisma));
  afterAll(async () => prisma.$disconnect());

  it("keeps a fixed 500-round snapshot and estimates at least nine quota days", async () => {
    await prisma.newsletterSubscription.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ id: `candidate-${i}`, email: `candidate-${i}@example.test`, requestedAt: NOW,
      requestId: `round-${i}`, requestSource: "DEFERRED", requestNoticeVersion: DEFERRED_NOTICE_VERSION, requestRetentionDays: 180, requestExpiresAt: new Date(NOW.getTime() + 180 * 86_400_000),
    })) });
    let clock = NOW;
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => clock, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: false, missingKeys: [], fingerprint: null }),
    });
    const preview = createNewsletterBackfillPreview({ repo: newsletterBackfillRepositoryPrisma, now: () => clock, createId: randomUUID, getReadiness: admin.getStatus });
    const first = await preview.create();
    expect(first.minimumQuotaDays).toBe(9);
    await prisma.newsletterSubscription.create({ data: { id: "later", email: "later@example.test", requestedAt: new Date(NOW.getTime() + 1), requestId: "later-round", requestSource: "DEFERRED", requestNoticeVersion: DEFERRED_NOTICE_VERSION, requestRetentionDays: 180, requestExpiresAt: new Date(NOW.getTime() + 180 * 86_400_000) } });
    expect((await preview.get(first.id)).counts.ELIGIBLE).toBe(500);
    expect(await prisma.newsletterBackfillPreviewMember.count({ where: { previewId: first.id } })).toBe(500);
    expect((await preview.create()).counts.ELIGIBLE).toBe(500);
    expect(await prisma.newsletterDeliveryJob.count()).toBe(0);
    clock = new Date(NOW.getTime() + 30 * 60 * 1000);
    await expect(preview.get(first.id)).rejects.toThrow();
    expect(await preview.purgeExpired()).toBe(2);
    expect(await prisma.newsletterBackfillPreviewMember.count()).toBe(0);
  });

  it("does not grant eligibility to an unrecognized notice version", async () => {
    await prisma.newsletterSubscription.create({ data: { id: "incomplete", email: "incomplete@example.test", requestedAt: NOW, requestId: "incomplete-round", requestSource: "DEFERRED", requestNoticeVersion: "unrecognized-notice", requestRetentionDays: 180, requestExpiresAt: new Date(NOW.getTime() + 180 * 86_400_000) } });
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW, createId: randomUUID, getConfiguration: async () => ({ emailEnabled: false, missingKeys: [], fingerprint: null }) });
    const preview = createNewsletterBackfillPreview({ repo: newsletterBackfillRepositoryPrisma, now: () => NOW, createId: randomUUID, getReadiness: admin.getStatus });
    expect((await preview.create()).counts).toMatchObject({ ELIGIBLE: 0, LEGACY: 1 });
  });

  it("does not requalify an initial delivery after its completed job metadata is purged", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    await prisma.newsletterSubscription.create({ data: { id: "processed-round", email: "processed-round@example.test", requestedAt: NOW, requestId: "round",
      requestSource: "DEFERRED", requestNoticeVersion: DEFERRED_NOTICE_VERSION, requestRetentionDays: 180, requestExpiresAt: new Date(NOW.getTime() + 180 * 86_400_000),
    } });
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "failed", code: "INVALID_REQUEST" }) });
    await stack.useCases.subscribe({ email: "processed-round@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    const later = new Date(NOW.getTime() + 30 * 86_400_000);
    expect(await newsletterDeliveryRepositoryPrisma.purgeDeliveryMetadata({ now: later, take: 50 })).toBe(1);
    await newsletterIntegrationStack({ deferred: true, now: later }).useCases.subscribe({ email: "processed-round@example.test", sourceKey: "source", captchaToken: "ok" });
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => later, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: false, missingKeys: [], fingerprint: null }),
    });
    const preview = createNewsletterBackfillPreview({ repo: newsletterBackfillRepositoryPrisma, now: () => later, createId: randomUUID, getReadiness: admin.getStatus });
    expect((await preview.create()).counts).toMatchObject({ ELIGIBLE: 0, PROCESSED: 1 });
  });

  it("classifies current rounds with an inclusive 24-hour boundary without sending or exposing recipients", async () => {
    const base = { status: "PENDING" as const, requestedAt: new Date(NOW.getTime() - 1000), requestSource: "DEFERRED", requestNoticeVersion: DEFERRED_NOTICE_VERSION, requestRetentionDays: 180, requestExpiresAt: new Date(NOW.getTime() + 86_400_000) };
    await prisma.newsletterSubscription.createMany({ data: [
      { ...base, id: "eligible", email: "eligible@example.test", requestId: "eligible-round" },
      { ...base, id: "short", email: "short@example.test", requestId: "short-round", requestExpiresAt: new Date(NOW.getTime() + 86_400_000 - 1) },
      { ...base, id: "expired", email: "expired@example.test", requestId: "expired-round", requestExpiresAt: NOW },
      { ...base, id: "confirmed", email: "confirmed@example.test", requestId: "confirmed-round", status: "CONFIRMED", confirmedAt: NOW },
      { id: "legacy", email: "legacy@example.test", requestedAt: base.requestedAt },
      { ...base, id: "processed", email: "processed@example.test", requestId: "processed-round", requestFirstAcceptedAt: NOW },
    ] });
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: false, missingKeys: ["RESEND_API_KEY"], fingerprint: null }),
    });
    const preview = createNewsletterBackfillPreview({ repo: newsletterBackfillRepositoryPrisma, now: () => NOW, createId: randomUUID, getReadiness: admin.getStatus });
    const result = await preview.create();
    expect(result.counts).toEqual({ ELIGIBLE: 1, PROCESSED: 1, INACTIVE: 1, EXPIRED: 1, INSUFFICIENT_TIME: 1, LEGACY: 1 });
    expect(result.readiness.ready).toBe(false);
    expect(JSON.stringify(result)).not.toContain("@example.test");
    expect(await prisma.newsletterDeliveryJob.count()).toBe(0);
    expect(await prisma.newsletterQuotaPeriod.count()).toBe(0);
    expect(await prisma.newsletterSubscription.count({ where: { confirmationTokenHash: { not: null } } })).toBe(0);
  });
});
